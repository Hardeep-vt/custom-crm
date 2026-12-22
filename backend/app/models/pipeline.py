from typing import TYPE_CHECKING

from sqlalchemy import String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.base import UUIDTimestampMixin

if TYPE_CHECKING:
    from app.models.pipeline_stage import PipelineStage


class Pipeline(UUIDTimestampMixin, Base):
    """A sales process containing an ordered set of stages."""

    __tablename__ = "pipelines"
    __table_args__ = (UniqueConstraint("name", name="uq_pipelines_name"),)

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    stages: Mapped[list["PipelineStage"]] = relationship(
        back_populates="pipeline",
        cascade="all, delete-orphan",
        order_by="PipelineStage.sort_order",
    )
