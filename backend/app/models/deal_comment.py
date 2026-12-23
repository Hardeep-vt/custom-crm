from uuid import UUID

from sqlalchemy import ForeignKey, Index, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.base import UUIDTimestampMixin
from app.models.user import User


class DealComment(UUIDTimestampMixin, Base):
    """A comment thread entry on a deal between sales lead and sales reps."""

    __tablename__ = "deal_comments"
    __table_args__ = (Index("ix_deal_comments_deal_created", "deal_id", "created_at"),)

    deal_id: Mapped[UUID] = mapped_column(
        ForeignKey("deals.id", ondelete="CASCADE"),
        nullable=False,
    )
    author_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)

    author: Mapped[User] = relationship(lazy="joined")
