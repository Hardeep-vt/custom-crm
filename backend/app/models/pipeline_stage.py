from uuid import UUID

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.base import UUIDTimestampMixin
from app.models.pipeline import Pipeline


class PipelineStage(UUIDTimestampMixin, Base):
    """An ordered step within a sales pipeline."""

    __tablename__ = "pipeline_stages"
    __table_args__ = (
        UniqueConstraint(
            "pipeline_id",
            "sort_order",
            name="uq_pipeline_stages_pipeline_sort_order",
        ),
        CheckConstraint(
            "NOT (is_won AND is_lost)",
            name="ck_pipeline_stages_not_won_and_lost",
        ),
    )

    pipeline_id: Mapped[UUID] = mapped_column(
        ForeignKey("pipelines.id", ondelete="RESTRICT"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False)
    is_won: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )
    is_lost: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )

    pipeline: Mapped[Pipeline] = relationship(back_populates="stages", lazy="joined")
