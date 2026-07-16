import asyncio
import json

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_context, require_admin
from app.core.context import RequestContext
from app.core.config import get_settings
from app.core.database import SessionLocal, get_db
from app.core.pagination import Page, PageParams
from app.models import Candidate, Score
from app.schemas import (
    CandidateCreate,
    CandidateDetail,
    CandidateListItem,
    InternalNotesUpdate,
    ScoreCreate,
    ScoreOut,
    SummaryTriggerResponse,
)
from app.services import candidate_service

router = APIRouter(prefix="/candidates", tags=["candidates"])
settings = get_settings()


@router.get("", response_model=Page[CandidateListItem])
async def list_candidates(
    status_filter: str | None = Query(default=None, alias="status"),
    role_applied: str | None = Query(default=None),
    skill: str | None = Query(default=None),
    keyword: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=None, ge=1),
    db: AsyncSession = Depends(get_db),
    ctx: RequestContext = Depends(get_current_context),
) -> Page[CandidateListItem]:
    params = PageParams.create(page=page, page_size=page_size)
    return await candidate_service.list_candidates(
        db,
        status_filter=status_filter,
        role_applied=role_applied,
        skill=skill,
        keyword=keyword,
        params=params,
    )


@router.post("", response_model=CandidateDetail, status_code=status.HTTP_201_CREATED)
async def create_candidate(
    payload: CandidateCreate,
    db: AsyncSession = Depends(get_db),
    ctx: RequestContext = Depends(get_current_context),
) -> CandidateDetail:
    candidate = await candidate_service.create_candidate(db, payload)
    return await candidate_service.get_candidate_detail(db, candidate.id, ctx)


@router.get("/{candidate_id}", response_model=CandidateDetail)
async def get_candidate(
    candidate_id: int,
    db: AsyncSession = Depends(get_db),
    ctx: RequestContext = Depends(get_current_context),
) -> CandidateDetail:
    return await candidate_service.get_candidate_detail(db, candidate_id, ctx)


@router.delete("/{candidate_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_candidate(
    candidate_id: int,
    db: AsyncSession = Depends(get_db),
    ctx: RequestContext = Depends(require_admin),
) -> None:
    await candidate_service.soft_delete_candidate(db, candidate_id)


@router.post("/{candidate_id}/scores", response_model=ScoreOut, status_code=status.HTTP_201_CREATED)
async def submit_score(
    candidate_id: int,
    payload: ScoreCreate,
    db: AsyncSession = Depends(get_db),
    ctx: RequestContext = Depends(get_current_context),
) -> ScoreOut:
    score = await candidate_service.add_score(db, candidate_id, payload, ctx)
    return ScoreOut.model_validate(score)


@router.patch("/{candidate_id}/notes", response_model=CandidateDetail)
async def update_notes(
    candidate_id: int,
    payload: InternalNotesUpdate,
    db: AsyncSession = Depends(get_db),
    ctx: RequestContext = Depends(require_admin),
) -> CandidateDetail:
    await candidate_service.update_internal_notes(db, candidate_id, payload.internal_notes)
    return await candidate_service.get_candidate_detail(db, candidate_id, ctx)


async def _run_summary_generation_in_background(candidate_id: int, delay_seconds: float) -> None:
    async with SessionLocal() as db:
        await candidate_service.generate_ai_summary(db, candidate_id, delay_seconds)


@router.post("/{candidate_id}/summary", response_model=SummaryTriggerResponse, status_code=status.HTTP_202_ACCEPTED)
async def trigger_summary(
    candidate_id: int,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    ctx: RequestContext = Depends(get_current_context),
) -> SummaryTriggerResponse:
    candidate = await candidate_service.get_candidate_or_404(db, candidate_id)
    candidate.ai_summary_status = "pending"
    await db.commit()

    background_tasks.add_task(
        _run_summary_generation_in_background, candidate_id, settings.mock_ai_delay_seconds
    )
    return SummaryTriggerResponse(
        ai_summary_status="pending",
        message="AI summary generation started. Poll GET /candidates/{id} for the result.",
    )


@router.get("/{candidate_id}/stream")
async def stream_scores(
    candidate_id: int,
    db: AsyncSession = Depends(get_db),
    ctx: RequestContext = Depends(get_current_context),
):
    await candidate_service.get_candidate_or_404(db, candidate_id)

    async def event_generator():
        last_seen_id = 0
        max_iterations = 300
        for _ in range(max_iterations):
            result = await db.execute(
                select(Score)
                .where(Score.candidate_id == candidate_id, Score.id > last_seen_id)
                .order_by(Score.id.asc())
            )
            rows = result.scalars().all()
            for row in rows:
                last_seen_id = row.id
                payload = ScoreOut.model_validate(row).model_dump(mode="json")
                yield f"event: score_update\ndata: {json.dumps(payload)}\n\n"
            yield ": keep-alive\n\n"
            await asyncio.sleep(1)

    return StreamingResponse(event_generator(), media_type="text/event-stream")
