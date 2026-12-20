from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, Index, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.base import UUIDTimestampMixin
from app.models.deal import Deal
from app.models.pipeline_stage import PipelineStage
from app.models.user import User


class DealStageHistory(UUIDTimestampMixin, Base):
    """An immutable record of a deal moving from one stage to another."""

    __tablename__ = "deal_stage_history"
    __table_args__ = (Index("ix_deal_stage_history_deal_changed_at", "deal_id", "changed_at"),)

    deal_id: Mapped[UUID] = mapped_column(
        ForeignKey("deals.id", ondelete="RESTRICT"), nullable=False
    )
    previous_stage_id: Mapped[UUID] = mapped_column(
        ForeignKey("pipeline_stages.id", ondelete="RESTRICT"), nullable=False
    )
    new_stage_id: Mapped[UUID] = mapped_column(
        ForeignKey("pipeline_stages.id", ondelete="RESTRICT"), nullable=False
    )
    changed_by_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    changed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(UTC),
        server_default=func.now(),
    )

    deal: Mapped[Deal] = relationship(back_populates="stage_history")
    previous_stage: Mapped[PipelineStage] = relationship(
        foreign_keys=[previous_stage_id], lazy="joined"
    )
    new_stage: Mapped[PipelineStage] = relationship(
        foreign_keys=[new_stage_id], lazy="joined"
    )
    changed_by: Mapped[User] = relationship(lazy="joined")
