from datetime import date
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import JSON, Date, ForeignKey, Integer, Numeric, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.base import UUIDTimestampMixin


class QuoteDraft(UUIDTimestampMixin, Base):
    __tablename__ = "quotes"

    company_id: Mapped[UUID] = mapped_column(ForeignKey("companies.id"), index=True)
    contact_id: Mapped[UUID | None] = mapped_column(ForeignKey("contacts.id"))
    deal_id: Mapped[UUID | None] = mapped_column(ForeignKey("deals.id"), index=True)
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    number: Mapped[str | None] = mapped_column(String(48), unique=True)
    status: Mapped[str] = mapped_column(String(24), index=True, default="draft")
    currency: Mapped[str] = mapped_column(String(3), default="USD")
    quote_date: Mapped[date] = mapped_column(Date)
    expiry_date: Mapped[date] = mapped_column(Date)
    subtotal: Mapped[Decimal] = mapped_column(Numeric(20, 2), default=Decimal(0))
    total: Mapped[Decimal] = mapped_column(Numeric(20, 2), default=Decimal(0))
    details: Mapped[dict[str, Any]] = mapped_column(JSON)


class QuoteVersion(UUIDTimestampMixin, Base):
    __tablename__ = "quote_versions"
    __table_args__ = (UniqueConstraint("quote_id", "revision"),)

    quote_id: Mapped[UUID] = mapped_column(ForeignKey("quotes.id"), index=True)
    revision: Mapped[int] = mapped_column(Integer)
    snapshot: Mapped[dict[str, Any]] = mapped_column(JSON)


class QuotePortalLink(UUIDTimestampMixin, Base):
    __tablename__ = "quote_portal_links"

    version_id: Mapped[UUID] = mapped_column(ForeignKey("quote_versions.id"), index=True)
    token_digest: Mapped[str] = mapped_column(String(64), unique=True)
    expires_on: Mapped[date] = mapped_column(Date)
    revoked: Mapped[bool] = mapped_column(default=False)
    viewed: Mapped[bool] = mapped_column(default=False)


class QuoteEvent(UUIDTimestampMixin, Base):
    __tablename__ = "quote_events"

    quote_id: Mapped[UUID] = mapped_column(ForeignKey("quotes.id"), index=True)
    actor_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    portal_link_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("quote_portal_links.id"), index=True
    )
    kind: Mapped[str] = mapped_column(String(32))
    detail: Mapped[str] = mapped_column(String(2000), default="")


class QuoteSeriesCounter(Base):
    __tablename__ = "quote_series_counters"

    prefix: Mapped[str] = mapped_column(String(20), primary_key=True)
    period: Mapped[str] = mapped_column(String(4), primary_key=True)
    next_number: Mapped[int] = mapped_column(Integer)
