from contextvars import ContextVar
from dataclasses import dataclass
from enum import StrEnum


class Role(StrEnum):
    REVIEWER = "reviewer"
    ADMIN = "admin"


@dataclass(frozen=True)
class RequestContext:
    user_id: int
    email: str
    role: Role

    @property
    def is_admin(self) -> bool:
        return self.role == Role.ADMIN

    def can_view_internal_notes(self) -> bool:
        return self.is_admin

    def can_view_all_scores(self) -> bool:
        return self.is_admin

    def owns_score(self, reviewer_id: int) -> bool:
        return self.user_id == reviewer_id


_current_context: ContextVar[RequestContext | None] = ContextVar("current_context", default=None)


def set_current_context(ctx: RequestContext) -> None:
    _current_context.set(ctx)


def get_current_context() -> RequestContext | None:
    return _current_context.get()
