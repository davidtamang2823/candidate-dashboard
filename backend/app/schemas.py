from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field

Role = Literal["reviewer", "admin"]
CandidateStatus = Literal["new", "reviewed", "hired", "rejected", "archived"]
SummaryStatus = Literal["none", "pending", "ready", "error"]


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: Role


class UserOut(BaseModel):
    id: int
    email: EmailStr
    role: Role
    model_config = {"from_attributes": True}


class ScoreCreate(BaseModel):
    category: str = Field(min_length=1, max_length=100)
    score: int = Field(ge=1, le=5)
    note: str | None = Field(default=None, max_length=2000)


class ScoreOut(BaseModel):
    id: int
    candidate_id: int
    category: str
    score: int
    reviewer_id: int
    note: str | None
    created_at: datetime
    model_config = {"from_attributes": True}


class CandidateCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    email: EmailStr
    role_applied: str = Field(min_length=1, max_length=255)
    skills: list[str] = Field(default_factory=list)
    status: CandidateStatus = "new"


class CandidateListItem(BaseModel):
    id: int
    name: str
    email: EmailStr
    role_applied: str
    status: CandidateStatus
    skills: list[str]
    created_at: datetime
    model_config = {"from_attributes": True}


class CandidateDetail(BaseModel):
    id: int
    name: str
    email: EmailStr
    role_applied: str
    status: CandidateStatus
    skills: list[str]
    created_at: datetime
    internal_notes: str | None
    ai_summary: str | None
    ai_summary_status: SummaryStatus
    ai_summary_updated_at: datetime | None
    scores: list[ScoreOut]
    model_config = {"from_attributes": True}


class InternalNotesUpdate(BaseModel):
    internal_notes: str = Field(max_length=5000)


class SummaryTriggerResponse(BaseModel):
    ai_summary_status: SummaryStatus
    message: str


class ErrorResponse(BaseModel):
    detail: str
