import asyncio

from sqlalchemy import func, select

from app.auth import hash_password
from app.core.database import init_db, session_scope
from app.models import Candidate, User

DEMO_ADMIN_EMAIL = "admin@techkraft.dev"
DEMO_ADMIN_PASSWORD = "AdminPass123!"
DEMO_REVIEWER_EMAIL = "reviewer@techkraft.dev"
DEMO_REVIEWER_PASSWORD = "ReviewerPass123!"


async def run() -> None:
    await init_db()
    async with session_scope() as db:
        existing_admin = await db.scalar(select(User).where(User.email == DEMO_ADMIN_EMAIL))
        if not existing_admin:
            db.add(User(
                email=DEMO_ADMIN_EMAIL,
                hashed_password=hash_password(DEMO_ADMIN_PASSWORD),
                role="admin",
            ))
            print(f"Created admin user: {DEMO_ADMIN_EMAIL} / {DEMO_ADMIN_PASSWORD}")

        existing_reviewer = await db.scalar(select(User).where(User.email == DEMO_REVIEWER_EMAIL))
        if not existing_reviewer:
            db.add(User(
                email=DEMO_REVIEWER_EMAIL,
                hashed_password=hash_password(DEMO_REVIEWER_PASSWORD),
                role="reviewer",
            ))
            print(f"Created reviewer user: {DEMO_REVIEWER_EMAIL} / {DEMO_REVIEWER_PASSWORD}")

        candidate_count = await db.scalar(select(func.count()).select_from(Candidate))
        if not candidate_count:
            sample = [
                Candidate(
                    name="Ava Chen", email="ava.chen@example.com", role_applied="Backend Engineer",
                    status="new", skills=["Python", "FastAPI", "PostgreSQL"],
                    internal_notes="Referred by internal team member.",
                ),
                Candidate(
                    name="Marcus Diallo", email="marcus.diallo@example.com", role_applied="Frontend Engineer",
                    status="reviewed", skills=["React", "TypeScript", "CSS"],
                    internal_notes="Strong portfolio, slightly light on testing experience.",
                ),
                Candidate(
                    name="Priya Nair", email="priya.nair@example.com", role_applied="Full Stack Engineer",
                    status="hired", skills=["Python", "React", "Docker", "AWS"],
                    internal_notes="Excellent system design round.",
                ),
                Candidate(
                    name="Tom Becker", email="tom.becker@example.com", role_applied="Backend Engineer",
                    status="rejected", skills=["Java", "Spring"],
                    internal_notes="Skills mismatch for current openings.",
                ),
                Candidate(
                    name="Sofia Alvarez", email="sofia.alvarez@example.com", role_applied="Data Engineer",
                    status="new", skills=["Python", "SQL", "Airflow"],
                    internal_notes=None,
                ),
            ]
            db.add_all(sample)
            print(f"Seeded {len(sample)} sample candidates.")


if __name__ == "__main__":
    asyncio.run(run())
