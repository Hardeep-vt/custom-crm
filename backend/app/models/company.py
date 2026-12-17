from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.base import UUIDTimestampMixin
from app.models.user import User


class Company(UUIDTimestampMixin, Base):
    """A company account owned by a CRM user."""

    __tablename__ = "companies"
    __table_args__ = (
        CheckConstraint("employee_count IS NULL OR employee_count >= 0", name="ck_companies_employee_count"),
        CheckConstraint("annual_revenue IS NULL OR annual_revenue >= 0", name="ck_companies_annual_revenue"),
        CheckConstraint("expected_team_size IS NULL OR expected_team_size >= 0", name="ck_companies_expected_team_size"),
        Index("ix_companies_name", "name"),
        Index("ix_companies_owner_id", "owner_id"),
        Index("ix_companies_industry", "industry"),
        Index("ix_companies_city", "city"),
    )

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    industry: Mapped[str | None] = mapped_column(String(120))
    city: Mapped[str | None] = mapped_column(String(120))
    employee_count: Mapped[int | None] = mapped_column(Integer)
    annual_revenue: Mapped[Decimal | None] = mapped_column(Numeric(16, 2))
    timezone: Mapped[str | None] = mapped_column(String(64))
    website: Mapped[str | None] = mapped_column(String(2048))
    linkedin_url: Mapped[str | None] = mapped_column(String(2048))
    expected_team_size: Mapped[int | None] = mapped_column(Integer)
    customer_since: Mapped[date | None] = mapped_column(Date)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    owner: Mapped[User] = relationship(lazy="joined")
    notes: Mapped[list["CompanyNote"]] = relationship(
        back_populates="company",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
