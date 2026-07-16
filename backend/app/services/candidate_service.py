import asyncio
from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import select, String
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.context import RequestContext
from app.core.pagination import Page, PageParams, paginate
from app.models import Candidate, Score
from app.schemas import CandidateCreate, CandidateDetail, CandidateListItem, ScoreCreate, ScoreOut


def _not_deleted(stmt):
    return stmt.where(Candidate.deleted_at.is_(None))


async def list_candidates(
    db: AsyncSession,
    *,
    status_filter: str | None,
    role_applied: str | None,
    skill: str | None,
    keyword: str | None,
    params: PageParams,
) -> Page[CandidateListItem]:
    stmt = select(Candidate)
    stmt = _not_deleted(stmt)

    if status_filter:
        stmt = stmt.where(Candidate.status == status_filter)
    if role_applied:
        stmt = stmt.where(Candidate.role_applied.ilike(f"%{role_applied}%"))
    if keyword:
        like = f"%{keyword}%"
        stmt = stmt.where((Candidate.name.ilike(like)) | (Candidate.email.ilike(like)))
    if skill:
        stmt = stmt.where(Candidate.skills.cast(String).ilike(f'%"{skill}"%'))

    stmt = stmt.order_by(Candidate.created_at.desc())

    rows, total = await paginate(db, stmt, params)
    items = [CandidateListItem.model_validate(r) for r in rows]
    return Page.build(items, total, params)


async def get_candidate_or_404(db: AsyncSession, candidate_id: int) -> Candidate:
    candidate = await db.get(Candidate, candidate_id)
    if candidate is None or candidate.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Candidate not found")
    return candidate


async def get_candidate_detail(db: AsyncSession, candidate_id: int, ctx: RequestContext) -> CandidateDetail:
    candidate = await get_candidate_or_404(db, candidate_id)
    all_scores = await candidate.awaitable_attrs.scores

    if ctx.can_view_all_scores():
        score_rows = all_scores
    else:
        score_rows = [s for s in all_scores if ctx.owns_score(s.reviewer_id)]

    scores = [ScoreOut.model_validate(s) for s in score_rows]

    return CandidateDetail(
        id=candidate.id,
        name=candidate.name,
        email=candidate.email,
        role_applied=candidate.role_applied,
        status=candidate.status,
        skills=candidate.skills or [],
        created_at=candidate.created_at,
        internal_notes=candidate.internal_notes if ctx.can_view_internal_notes() else None,
        ai_summary=candidate.ai_summary,
        ai_summary_status=candidate.ai_summary_status,
        ai_summary_updated_at=candidate.ai_summary_updated_at,
        scores=scores,
    )


async def create_candidate(db: AsyncSession, payload: CandidateCreate) -> Candidate:
    candidate = Candidate(
        name=payload.name,
        email=payload.email,
        role_applied=payload.role_applied,
        skills=payload.skills,
        status=payload.status,
    )
    db.add(candidate)
    await db.commit()
    await db.refresh(candidate)
    return candidate


async def soft_delete_candidate(db: AsyncSession, candidate_id: int) -> None:
    candidate = await get_candidate_or_404(db, candidate_id)
    candidate.deleted_at = datetime.now(timezone.utc)
    candidate.status = "archived"
    await db.commit()


async def add_score(db: AsyncSession, candidate_id: int, payload: ScoreCreate, ctx: RequestContext) -> Score:
    await get_candidate_or_404(db, candidate_id)  # 404s if missing/deleted
    score = Score(
        candidate_id=candidate_id,
        category=payload.category,
        score=payload.score,
        note=payload.note,
        reviewer_id=ctx.user_id,
    )
    db.add(score)
    await db.commit()
    await db.refresh(score)
    return score


async def update_internal_notes(db: AsyncSession, candidate_id: int, notes: str) -> Candidate:
    candidate = await get_candidate_or_404(db, candidate_id)
    candidate.internal_notes = notes
    await db.commit()
    await db.refresh(candidate)
    return candidate


_MOCK_SUMMARY_TEMPLATE = (
    "{name} applied for {role}. Based on {n_scores} recorded review score(s), "
    "the panel's average rating is {avg:.1f}/5. Notable skills: {skills}. "
    "This is a generated placeholder summary - in production this would call "
    "an LLM with the candidate's resume and interview notes."
)


async def generate_ai_summary(db: AsyncSession, candidate_id: int, delay_seconds: float) -> None:
    candidate = await db.get(Candidate, candidate_id)
    if candidate is None:
        return

    candidate.ai_summary_status = "pending"
    await db.commit()

    try:
        await asyncio.sleep(delay_seconds)

        scores = await candidate.awaitable_attrs.scores
        avg = sum(s.score for s in scores) / len(scores) if scores else 0.0
        summary = _MOCK_SUMMARY_TEMPLATE.format(
            name=candidate.name,
            role=candidate.role_applied,
            n_scores=len(scores),
            avg=avg,
            skills=", ".join(candidate.skills) if candidate.skills else "none listed",
        )

        candidate.ai_summary = summary
        candidate.ai_summary_status = "ready"
        candidate.ai_summary_updated_at = datetime.now(timezone.utc)
        await db.commit()
    except Exception:
        candidate.ai_summary_status = "error"
        await db.commit()
        raise
