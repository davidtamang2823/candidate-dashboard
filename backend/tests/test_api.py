import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.main import app

TEST_DATABASE_URL = "sqlite+aiosqlite:///:memory:"
engine = create_async_engine(
    TEST_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = async_sessionmaker(bind=engine, expire_on_commit=False)


@pytest_asyncio.fixture()
async def db_session():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session = TestingSessionLocal()
    try:
        yield session
    finally:
        await session.close()
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)


@pytest_asyncio.fixture()
async def client(db_session):
    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac
    app.dependency_overrides.clear()


async def _register(client, email, password="Password123!"):
    resp = await client.post("/auth/register", json={"email": email, "password": password})
    assert resp.status_code == 201, resp.text
    return resp.json()["access_token"]


def _auth_headers(token):
    return {"Authorization": f"Bearer {token}"}


# ---------- 1. API endpoint test ----------

async def test_create_and_fetch_candidate(client):
    token = await _register(client, "reviewer1@example.com")
    headers = _auth_headers(token)

    create_resp = await client.post(
        "/candidates",
        headers=headers,
        json={
            "name": "Jane Doe",
            "email": "jane.doe@example.com",
            "role_applied": "Backend Engineer",
            "skills": ["Python", "FastAPI"],
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    body = create_resp.json()
    assert body["name"] == "Jane Doe"
    assert body["status"] == "new"
    assert body["skills"] == ["Python", "FastAPI"]
    candidate_id = body["id"]

    get_resp = await client.get(f"/candidates/{candidate_id}", headers=headers)
    assert get_resp.status_code == 200
    assert get_resp.json()["email"] == "jane.doe@example.com"


# ---------- 2. Auth enforcement: reviewer isolation ----------

async def test_reviewer_cannot_see_another_reviewers_scores(client):
    token_a = await _register(client, "reviewer_a@example.com")
    token_b = await _register(client, "reviewer_b@example.com")

    create_resp = await client.post(
        "/candidates",
        headers=_auth_headers(token_a),
        json={"name": "Alex Kim", "email": "alex.kim@example.com", "role_applied": "Data Engineer"},
    )
    candidate_id = create_resp.json()["id"]

    score_resp = await client.post(
        f"/candidates/{candidate_id}/scores",
        headers=_auth_headers(token_a),
        json={"category": "technical", "score": 4, "note": "Solid"},
    )
    assert score_resp.status_code == 201

    await client.post(
        f"/candidates/{candidate_id}/scores",
        headers=_auth_headers(token_b),
        json={"category": "communication", "score": 3},
    )

    detail_b = (await client.get(f"/candidates/{candidate_id}", headers=_auth_headers(token_b))).json()
    assert len(detail_b["scores"]) == 1
    assert detail_b["scores"][0]["category"] == "communication"

    detail_a = (await client.get(f"/candidates/{candidate_id}", headers=_auth_headers(token_a))).json()
    assert len(detail_a["scores"]) == 1
    assert detail_a["scores"][0]["category"] == "technical"


async def test_reviewer_cannot_view_internal_notes(client):
    token = await _register(client, "reviewer_c@example.com")
    create_resp = await client.post(
        "/candidates",
        headers=_auth_headers(token),
        json={"name": "Sam Park", "email": "sam.park@example.com", "role_applied": "PM"},
    )
    candidate_id = create_resp.json()["id"]

    detail = (await client.get(f"/candidates/{candidate_id}", headers=_auth_headers(token))).json()
    assert detail["internal_notes"] is None

    edit_resp = await client.patch(
        f"/candidates/{candidate_id}/notes",
        headers=_auth_headers(token),
        json={"internal_notes": "trying to sneak this in"},
    )
    assert edit_resp.status_code == 403


# ---------- 3. Registration cannot self-assign a role ----------

async def test_registration_ignores_client_supplied_role(client):
    resp = await client.post(
        "/auth/register",
        json={"email": "sneaky@example.com", "password": "Password123!", "role": "admin"},
    )
    assert resp.status_code == 201
    assert resp.json()["role"] == "reviewer"


# ---------- 4. Soft delete ----------

async def test_delete_candidate_is_soft_delete(client, db_session):
    await _register(client, "admin1@example.com")
    from app.models import User
    user = await db_session.scalar(select(User).where(User.email == "admin1@example.com"))
    user.role = "admin"
    await db_session.commit()

    admin_login = await client.post(
        "/auth/login", json={"email": "admin1@example.com", "password": "Password123!"}
    )
    admin_token = admin_login.json()["access_token"]

    create_resp = await client.post(
        "/candidates",
        headers=_auth_headers(admin_token),
        json={"name": "To Delete", "email": "todelete@example.com", "role_applied": "QA"},
    )
    candidate_id = create_resp.json()["id"]

    del_resp = await client.delete(f"/candidates/{candidate_id}", headers=_auth_headers(admin_token))
    assert del_resp.status_code == 204

    from app.models import Candidate
    row = await db_session.get(Candidate, candidate_id)
    assert row is not None
    assert row.status == "archived"
    assert row.deleted_at is not None

    get_resp = await client.get(f"/candidates/{candidate_id}", headers=_auth_headers(admin_token))
    assert get_resp.status_code == 404


# ---------- 5. Pagination ceiling ----------

async def test_page_size_is_capped_at_max(client):
    token = await _register(client, "reviewer_pg@example.com")
    resp = await client.get("/candidates?page_size=500", headers=_auth_headers(token))
    assert resp.status_code == 200
    assert resp.json()["page_size"] == 50
