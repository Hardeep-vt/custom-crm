from uuid import UUID

from sqlalchemy import ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.base import UUIDTimestampMixin
from app.models.user import User


class CompanyNote(UUIDTimestampMixin, Base):
    """Dated free-form context attached to a company."""

    __tablename__ = "company_notes"
    __table_args__ = (
        Index("ix_company_notes_company_created", "company_id", "created_at"),
    )

    company_id: Mapped[UUID] = mapped_column(
        ForeignKey("companies.id", ondelete="CASCADE"), nullable=False
    )
    author_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)

    company: Mapped["Company"] = relationship(back_populates="notes")
    author: Mapped[User] = relationship(lazy="joined")
