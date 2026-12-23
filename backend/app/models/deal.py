from datetime import date, datetime
from decimal import Decimal
from typing import TYPE_CHECKING
from uuid import UUID

from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Index, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.base import UUIDTimestampMixin
from app.models.company import Company
from app.models.contact import Contact
from app.models.pipeline import Pipeline
from app.models.pipeline_stage import PipelineStage
from app.models.user import User

if TYPE_CHECKING:
    from app.models.deal_stage_history import DealStageHistory


class Deal(UUIDTimestampMixin, Base):
    """A USD-valued business opportunity tracked through a pipeline."""

    __tablename__ = "deals"
    __table_args__ = (
        CheckConstraint(
            "priority IN ('low', 'medium', 'high')",
            name="ck_deals_priority",
        ),
        CheckConstraint(
            "amount IS NULL OR amount >= 0",
            name="ck_deals_amount_nonnegative",
        ),
        Index("ix_deals_pipeline_id", "pipeline_id"),
        Index("ix_deals_stage_id", "stage_id"),
        Index("ix_deals_company_id", "company_id"),
        Index("ix_deals_owner_id", "owner_id"),
        Index("ix_deals_primary_contact_id", "primary_contact_id"),
    )

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    pipeline_id: Mapped[UUID] = mapped_column(
        ForeignKey("pipelines.id", ondelete="RESTRICT"),
        nullable=False,
    )
    stage_id: Mapped[UUID] = mapped_column(
        ForeignKey("pipeline_stages.id", ondelete="RESTRICT"),
        nullable=False,
    )
    initial_stage_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("pipeline_stages.id", ondelete="RESTRICT"),
        nullable=True,
    )
    company_id: Mapped[UUID] = mapped_column(
        ForeignKey("companies.id", ondelete="RESTRICT"),
        nullable=False,
    )
    owner_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    initial_owner_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=True,
    )
    primary_contact_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("contacts.id", ondelete="SET NULL"),
        nullable=True,
    )
    expected_close_date: Mapped[date | None] = mapped_column(Date)
    priority: Mapped[str] = mapped_column(String(16), nullable=False, default="medium")
    amount: Mapped[Decimal | None] = mapped_column(Numeric(16, 2))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    pipeline: Mapped[Pipeline] = relationship(lazy="joined")
    stage: Mapped[PipelineStage] = relationship(foreign_keys=[stage_id], lazy="joined")
    initial_stage: Mapped[PipelineStage | None] = relationship(
        foreign_keys=[initial_stage_id],
        lazy="joined",
    )
    company: Mapped[Company] = relationship(lazy="joined")
    owner: Mapped[User] = relationship(foreign_keys=[owner_id], lazy="joined")
    initial_owner: Mapped[User | None] = relationship(
        foreign_keys=[initial_owner_id],
        lazy="joined",
    )
    primary_contact: Mapped[Contact | None] = relationship(lazy="joined")
    stage_history: Mapped[list["DealStageHistory"]] = relationship(
        back_populates="deal",
        order_by="DealStageHistory.changed_at",
        passive_deletes=True,
    )
