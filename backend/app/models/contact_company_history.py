from datetime import datetime
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.base import UUIDTimestampMixin
from app.models.company import Company
from app.models.contact import Contact


class ContactCompanyHistory(UUIDTimestampMixin, Base):
    """A time-bounded company affiliation for a contact."""

    __tablename__ = "contact_company_history"
    __table_args__ = (
        Index("ix_contact_company_history_contact_dates", "contact_id", "started_at"),
        Index("ix_contact_company_history_company_ended", "company_id", "ended_at"),
    )

    contact_id: Mapped[UUID] = mapped_column(ForeignKey("contacts.id", ondelete="CASCADE"), nullable=False)
    company_id: Mapped[UUID] = mapped_column(ForeignKey("companies.id", ondelete="RESTRICT"), nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    contact: Mapped[Contact] = relationship()
    company: Mapped[Company] = relationship(lazy="joined")
