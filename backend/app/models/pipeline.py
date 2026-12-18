from sqlalchemy import String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.base import UUIDTimestampMixin


class Pipeline(UUIDTimestampMixin, Base):
    """A sales process containing an ordered set of stages."""

    __tablename__ = "pipelines"
    __table_args__ = (UniqueConstraint("name", name="uq_pipelines_name"),)

    name: Mapped[str] = mapped_column(String(200), nullable=False)
