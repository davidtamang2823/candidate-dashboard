# Candidate Scoring & Review Dashboard

An internal tool for TechKraft's recruitment team: reviewers score candidates across categories, admins get full visibility (including internal notes and every reviewer's scores), and a mock "AI summary" step demonstrates an async external-call pattern.

Backend: **FastAPI + SQLAlchemy (SQLite)** · Frontend: **React + Vite** · Auth: **JWT with reviewer/admin RBAC**

---

## Contents

- [Setup & run](#setup--run)
- [Architecture overview](#architecture-overview)
- [Architecture Decision Record](#architecture-decision-record)
- [Debugging signal — bug identification](#debugging-signal--bug-identification)
- [Learning reflection](#learning-reflection)
- [Example API calls](#example-api-calls)
- [Testing](#testing)
- [Known limitations / what I'd do with more time](#known-limitations--what-id-do-with-more-time)

---

## Setup & run

### Option A — Docker Compose (recommended)

```bash
cp .env.example ./backend/.env
docker compose up --build
```

- Backend: **http://localhost:8000** (docs at `/docs`)
- Frontend: **http://localhost:5173**

On startup the backend container automatically runs `python -m app.seed`, which is idempotent (safe to run on every restart) and creates:

| Role | Email | Password |
|---|---|---|
| Admin | `admin@techkraft.dev` | `AdminPass123!` |
| Reviewer | `reviewer@techkraft.dev` | `ReviewerPass123!` |

...plus 5 sample candidates. Log in with either account at `http://localhost:5173`.

To stop: `docker compose down` (add `-v` to also drop the SQLite volume).

### Option B — Run standalone (no Docker)

**Backend**

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python -m app.seed          # creates demo users + sample candidates
uvicorn app.main:app --reload --port 8000
```

**Frontend** (separate terminal)

```bash
cd frontend
cp .env.example .env
npm install
npm run dev                 # runs on port 5173
```

---

## Architecture overview

```
backend/app/
├── main.py                    FastAPI app, CORS, lifespan (init_db)
├── models.py                  SQLAlchemy models: User, Candidate, Score
├── schemas.py                 Pydantic request/response contracts
├── auth.py                    JWT issuance/verification, password hashing, RBAC dependencies
├── seed.py                    Idempotent demo data script
├── core/
│   ├── config.py               Centralized pydantic-settings config (env-driven)
│   ├── database.py             Engine/session setup, get_db dependency
│   ├── pagination.py           PageParams/Page + paginate() — DB-level LIMIT/OFFSET
│   └── context.py              RequestContext — resolves "who is asking" once per request,
│                                 centralizes RBAC checks (is_admin, owns_score, etc.)
├── routers/
│   ├── auth.py                 POST /auth/register, /auth/login
│   └── candidates.py           All /candidates* endpoints
└── services/
    └── candidate_service.py    Business logic: filtering, score visibility, soft delete,
                                  mock AI summary generation
```

**Note on structure:** the assignment's directory diagram didn't show a `core/` package; I added it (with `database.py`, `config.py`, `pagination.py`, `context.py`) to keep cross-cutting concerns — DB session lifecycle, settings, pagination, and the request-scoped auth context — out of `models.py`/`auth.py` and reusable across routers without circular imports. Everything else follows the expected layout.

**Request flow for a protected endpoint:** router → `get_current_context` (decodes JWT, loads `User`, builds an immutable `RequestContext`) → service function (receives `RequestContext`, applies RBAC + business rules) → response schema shaped per-role (e.g. `internal_notes` is `None` for reviewers at the schema level, not just hidden in the UI).

---

## Architecture Decision Record

### 1. Fully async stack — FastAPI + async SQLAlchemy (aiosqlite), not just async route signatures

**Context:** The API needed native async support end-to-end — not just an `async def` on the one route that calls the mock LLM, but a design where *no* request handler blocks the event loop for another in-flight request. That's a real constraint here, not a theoretical one: 50 reviewers could be listing/scoring candidates while someone else's AI summary is mid-generation.

**Decision:** Async SQLAlchemy (`AsyncSession`, `create_async_engine`) against SQLite via the `aiosqlite` driver, `async def` on every route handler, `await` on every DB call. Two details this forced that a sync build wouldn't have surfaced:
- **Relationship loading:** `candidate.scores` is a lazy relationship. Under the async ORM, touching it as a plain attribute outside a sync context raises `MissingGreenlet`. `Base` mixes in SQLAlchemy's `AsyncAttrs`, so the service layer does `await candidate.awaitable_attrs.scores` instead — an explicit awaited load rather than an implicit sync one.
- **bcrypt is CPU-bound and deliberately slow (~100-300ms).** Calling it directly inside an `async def` handler would block the event loop for that whole duration — worse than the sync version, where FastAPI's threadpool would have absorbed it for free. `routers/auth.py` wraps both `hash_password` and `verify_password` in `asyncio.to_thread(...)` so hashing runs off the event loop.

I verified this isn't just correct on paper: while a `POST /candidates/1/summary` call is mid-flight (2s mock delay), 5 concurrent `GET /candidates` requests from other "reviewers" each complete in ~30-40ms — the event loop keeps serving other traffic instead of queueing behind the "LLM call."

**Trade-off:** SQLite itself still serializes writes internally regardless of driver, so async SQLAlchemy doesn't buy real *throughput* here the way it would against Postgres — the benefit in this codebase is specifically "the mock external LLM call doesn't stall other requests," not "the database got faster." The schema/engine setup (`database_url` in `core/config.py`) is written so switching to `postgresql+asyncpg://...` for a production deployment is a one-line change with no code above the engine touched.

### 2. FastAPI over Flask/Django

**Context:** Beyond the async requirement above, the API needed strict request/response validation around RBAC-sensitive fields (`internal_notes`, `role`), and fast iteration without hand-building an OpenAPI spec for an internal tool other engineers will consume.

**Decision:** FastAPI + Pydantic v2, with validation that fails loudly at the schema boundary instead of deep in a view function, plus auto-generated interactive docs (`/docs`).

**Trade-off:** Flask has a larger plugin ecosystem and Django ships auth/admin for free — both would've meant less hand-rolled RBAC code. I accepted writing my own JWT/RBAC layer in exchange for FastAPI's native async support and validation.

### 3. Relational schema (SQLite/SQLAlchemy) over a DynamoDB-style single-table design

**Context:** The assignment allowed either. `candidates` and `scores` have a natural one-to-many relationship, and the list endpoint needs to filter on **four independent dimensions at once** (status, role_applied, skill, keyword) plus paginate — that's the case relational indexes are built for. A single-table NoSQL design would need a GSI per filter dimension and application-side intersection of results for combined filters, which is more complex for no benefit at this scale.

**Decision:** SQLAlchemy models with FKs and targeted indexes: `candidates.status`, `candidates.role_applied`, a composite `(status, role_applied)`, and `scores.candidate_id` / `scores.reviewer_id` (the two columns every detail-page load and ownership check filters on).

**Trade-off:** `skills` is stored as a JSON column (SQLite has no array type), so the skill filter falls back to a `LIKE` scan over the serialized array instead of using an index — acceptable at take-home scale, but the first thing I'd change for production (see [Limitations](#known-limitations--what-id-do-with-more-time)).

### 4. Stateless JWT auth with a centralized RequestContext

**Context:** Two roles with different visibility rules (reviewers see only their own scores and never `internal_notes`; admins see everything), and a hard requirement that registration can never let a client self-assign `role=admin`.

**Decision:** JWT (HS256) carrying `{sub, email, role}`, verified once per request by the `get_current_context` dependency into an immutable `RequestContext` (`app/core/context.py`). RBAC rules live as methods on that object (`can_view_internal_notes()`, `owns_score(reviewer_id)`) instead of `if user.role == "admin"` checks scattered across routers. `RegisterRequest` has no `role` field at all, and `routers/auth.py` hardcodes `role="reviewer"` when constructing the `User` — there's no code path that reads a role from the request body.

**Trade-off:** JWTs are stateless, so there's no way to revoke a token before it expires short of an allow/deny-list I didn't build. Mitigated with a short (60 min) expiry; a production version would add refresh tokens plus a revocation list for logout-everywhere / compromised-token scenarios.

---

## Debugging signal — bug identification

```python
def search_candidates(status: str, keyword: str, page: int, page_size: int):
    all_candidates = db.execute("SELECT * FROM candidates").fetchall()
    filtered = [c for c in all_candidates if c["status"] == status]
    # ... also filter by keyword in Python ...
    offset = (page - 1) * page_size
    return filtered[offset : offset + page_size]
```

**The issue:** this loads the **entire `candidates` table** into application memory on every single call, then does filtering and pagination in Python instead of in SQL. Concretely:

1. **No `WHERE` clause** — the database can't use the `status`/`keyword` indexes at all; it does a full table scan and ships every row (including columns nobody asked for, like `internal_notes`) across the wire to the app process, every request.
2. **Pagination happens after loading everything** — `page=1, page_size=20` against a million-row table still pulls all million rows into memory just to keep the first 20. Memory and latency scale with **total table size**, not with **result size**, which is the opposite of what pagination is supposed to buy you.
3. **No total count** — with this approach you also can't cheaply report `total`/`total_pages` for the pagination UI without a second full scan.
4. **Unconditional status filter** — `c["status"] == status` runs even if the caller didn't pass a `status` filter, so "no filter" isn't representable; every request effectively requires a status.

**Why it matters at scale:** at 100 candidates this is invisible. At 100,000+ (or under concurrent load — 50 reviewers hitting the list page at once), every request does an O(n) full-table transfer and Python-side scan regardless of how selective the filter is. That's DB I/O, network transfer, and app memory that all grow unboundedly with table size, and it starves the connection pool since each request holds a connection longer than it needs to.

**The fix:** push filtering and pagination down to SQL — build the `WHERE` clauses from whichever filters were actually supplied, then apply `LIMIT`/`OFFSET` (or better, keyset pagination at larger scale) in the query itself, and get the total via a separate `COUNT(*)` over the *filtered* query, not the whole table. That's exactly what `core/pagination.py` + `services/candidate_service.list_candidates()` do in this repo: a SQLAlchemy `Select` gets `.where(...)` clauses appended conditionally, `paginate()` runs `SELECT COUNT(*) FROM (filtered subquery)` and `SELECT ... LIMIT ... OFFSET ...` — both hitting the indexes defined on `models.py`, and neither ever materializing rows the caller didn't ask for.

---

## Learning reflection

The backend started with sync SQLAlchemy sessions and mostly-sync route handlers, reasoning that FastAPI's threadpool makes sync `def` handlers non-blocking anyway, and that the assignment's async requirement was really about the mock LLM call specifically. Converting it to a fully async stack (`AsyncSession` + `async def` everywhere) surfaced two things I hadn't hit before: the async ORM's `MissingGreenlet` error the first time I touched a lazy relationship (`candidate.scores`) outside a sync context, fixed via SQLAlchemy's `AsyncAttrs`/`awaitable_attrs` pattern; and the fact that `async def` is not a free non-blocking guarantee — bcrypt hashing is CPU-bound and would've silently stalled the event loop for ~100-300ms per login/register if I hadn't explicitly offloaded it with `asyncio.to_thread`. I confirmed the fix actually works by firing concurrent requests during a live 2-second mock-summary call and watching them return in milliseconds instead of queueing. Given more time, I'd replace the polling-based AI-summary status check (frontend polls `GET /candidates/{id}` every second) with the SSE endpoint I already stretch-implemented for scores, and back summary generation with a real task queue (Celery/RQ) instead of `BackgroundTasks`, so an in-flight "AI call" survives a server restart.

---

## Example API calls

Base URL: `http://localhost:8000`. Prices below use the seeded demo accounts.

```bash
# Register (role is always "reviewer" — see auth.py)
curl -X POST http://localhost:8000/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"newreviewer@techkraft.dev","password":"SomePass123!"}'

# Login
curl -X POST http://localhost:8000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"reviewer@techkraft.dev","password":"ReviewerPass123!"}'
# → { "access_token": "...", "token_type": "bearer", "role": "reviewer" }

TOKEN="paste-access-token-here"

# List candidates, filtered + paginated
curl "http://localhost:8000/candidates?status=new&role_applied=Backend&page=1&page_size=10" \
  -H "Authorization: Bearer $TOKEN"

# Candidate detail (internal_notes will be null for a reviewer, populated for an admin)
curl http://localhost:8000/candidates/1 \
  -H "Authorization: Bearer $TOKEN"

# Submit a score
curl -X POST http://localhost:8000/candidates/1/scores \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"category":"technical","score":4,"note":"Strong system design answer"}'

# Trigger the mock AI summary (returns immediately with status=pending;
# poll GET /candidates/1 — status flips to "ready" ~2s later)
curl -X POST http://localhost:8000/candidates/1/summary \
  -H "Authorization: Bearer $TOKEN"

# Admin: edit internal notes (403 if attempted with a reviewer token)
ADMIN_TOKEN="paste-admin-access-token-here"
curl -X PATCH http://localhost:8000/candidates/1/notes \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"internal_notes":"Referred by internal team member."}'

# Admin: soft-delete (archive) a candidate — never a hard delete
curl -X DELETE http://localhost:8000/candidates/1 \
  -H "Authorization: Bearer $ADMIN_TOKEN"

# Stretch goal: SSE stream of score updates for a candidate
curl -N http://localhost:8000/candidates/1/stream \
  -H "Authorization: Bearer $TOKEN"
```

---

## Testing
### Option 1
```bash
sudo docker exec -it <backend_container_name> pytest ./tests/ -v
```

### Option 2
```bash
cd backend
source .venv/bin/activate   # if not already active
pytest tests/ -v
```

`tests/test_api.py` covers, against an isolated in-memory SQLite database:

1. **API endpoint test** — create a candidate, fetch it back, assert the response shape.
2. **Auth enforcement** — a reviewer cannot see another reviewer's scores on the same candidate (each sees only their own).
3. Reviewers cannot view or edit `internal_notes` (null on read, 403 on the admin-only PATCH endpoint).
4. Registration ignores a client-supplied `role` field — always creates a reviewer.
5. Soft delete — the row still exists after `DELETE`, with `status="archived"` and `deleted_at` set; the normal `GET` now 404s.
6. Pagination — `page_size` is clamped to the configured max (50) even if a larger value is requested.

---

## Known limitations / what I'd do with more time

Documenting these explicitly rather than leaving them implicit:

- **Skill filtering** uses a `LIKE` scan over a serialized JSON column (no array index in SQLite). At real scale I'd normalize into a `candidate_skills(candidate_id, skill)` join table with its own index, or move to Postgres with a GIN-indexed array/jsonb column.
- **SSE endpoint** (`GET /candidates/{id}/stream`) is a working stretch-goal implementation, but it's **polling-based** (checks for new scores every second) rather than push-based, and holds one DB connection open for the life of each connected client (up to 5 minutes). A production version would publish onto Redis pub/sub or SNS/SQS on score creation and subscribe here instead — noting this as a conscious scope trade-off, not an oversight.
- **Mock AI summary** runs via FastAPI `BackgroundTasks` with a fresh DB session — simple and correctly non-blocking (verified live — see Learning reflection), but an in-flight generation wouldn't survive a server restart. A real task queue (Celery/RQ) would fix that.
- **No token revocation / refresh tokens** — see ADR #4. Short expiry (60 min) is the mitigation for this take-home.
- **No rate limiting** on auth endpoints — would add before this touched anything beyond an internal tool.
