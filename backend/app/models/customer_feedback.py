from datetime import date
from uuid import UUID

from sqlalchemy import CheckConstraint, Date, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.base import UUIDTimestampMixin
from app.models.user import User


class CustomerFeedback(UUIDTimestampMixin, Base):
    """Customer feedback entry recorded for an account."""

    __tablename__ = "customer_feedback"
    __table_args__ = (
        CheckConstraint(
            "sentiment IN ('positive', 'neutral', 'negative')",
            name="ck_customer_feedback_sentiment",
        ),
        CheckConstraint(
            "rating IS NULL OR (rating >= 1 AND rating <= 5)",
            name="ck_customer_feedback_rating",
        ),
        Index("ix_customer_feedback_company_recorded", "company_id", "recorded_at"),
    )

    company_id: Mapped[UUID] = mapped_column(
        ForeignKey("companies.id", ondelete="CASCADE"),
        nullable=False,
    )
    author_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    sentiment: Mapped[str] = mapped_column(String(16), nullable=False, default="positive")
    rating: Mapped[int | None] = mapped_column(Integer)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    recorded_at: Mapped[date] = mapped_column(Date, nullable=False)

    author: Mapped[User] = relationship(lazy="joined")
