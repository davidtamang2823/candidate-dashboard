from dataclasses import dataclass
from typing import Generic, Sequence, TypeVar

from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import Select

from app.core.config import get_settings

settings = get_settings()

T = TypeVar("T")


@dataclass
class PageParams:
    page: int
    page_size: int

    @classmethod
    def create(cls, page: int = 1, page_size: int | None = None) -> "PageParams":
        page = max(1, page)
        page_size = page_size or settings.default_page_size
        page_size = min(max(1, page_size), settings.max_page_size)
        return cls(page=page, page_size=page_size)

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.page_size

    @property
    def limit(self) -> int:
        return self.page_size


class Page(BaseModel, Generic[T]):
    items: list[T]
    total: int
    page: int
    page_size: int
    total_pages: int

    @classmethod
    def build(cls, items: Sequence[T], total: int, params: PageParams) -> "Page[T]":
        total_pages = (total + params.page_size - 1) // params.page_size if total else 0
        return cls(
            items=list(items),
            total=total,
            page=params.page,
            page_size=params.page_size,
            total_pages=total_pages,
        )


async def paginate(db: AsyncSession, base_stmt: Select, params: PageParams) -> tuple[list, int]:
    total = await db.scalar(select(func.count()).select_from(base_stmt.subquery())) or 0
    result = await db.execute(base_stmt.offset(params.offset).limit(params.limit))
    rows = result.scalars().all()
    return rows, total
