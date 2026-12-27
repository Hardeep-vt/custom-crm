from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.base import UTCDateTime, UUIDTimestampMixin
from app.models.user import User


class QuoteApproval(UUIDTimestampMixin, Base):
    __tablename__ = "quote_approvals"
    __table_args__ = (
        UniqueConstraint("quote_id", "attempt"),
        CheckConstraint("attempt > 0", name="ck_quote_approvals_positive_attempt"),
        CheckConstraint(
            "(status = 'pending' AND reviewer_id IS NULL AND reviewed_at IS NULL) OR "
            "(status IN ('approved', 'rejected') "
            "AND reviewer_id IS NOT NULL AND reviewed_at IS NOT NULL)",
            name="ck_quote_approvals_review",
        ),
        Index("ix_quote_approvals_status_created_at", "status", "created_at"),
    )

    quote_id: Mapped[UUID] = mapped_column(ForeignKey("quotes.id"))
    attempt: Mapped[int]
    status: Mapped[str] = mapped_column(String(12), default="pending")
    requester_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    request_note: Mapped[str] = mapped_column(String(2000), default="")
    reviewer_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    review_note: Mapped[str] = mapped_column(String(2000), default="")
    reviewed_at: Mapped[datetime | None] = mapped_column(UTCDateTime())

    requester: Mapped[User] = relationship(foreign_keys=[requester_id], lazy="joined")
    reviewer: Mapped[User | None] = relationship(foreign_keys=[reviewer_id], lazy="joined")
