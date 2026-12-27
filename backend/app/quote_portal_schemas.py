from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.quote_charge_schemas import PricedItem
from app.quote_note_schemas import CustomerQuoteNote

PortalDecision = Literal["accepted", "rejected"]
PortalEventKind = Literal["viewed", "downloaded", "accepted", "rejected", "commented"]


class PortalInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class PortalLinkInput(PortalInput):
    expires_on: date | None = None


class PortalDecisionInput(PortalInput):
    decision: PortalDecision


class PortalCommentInput(PortalInput):
    comment: str = Field(min_length=1, max_length=2000)

    @field_validator("comment")
    @classmethod
    def validate_text(cls, value: str) -> str:
        if any(ord(character) < 32 and character not in "\r\n\t" for character in value):
            raise ValueError("Enter a plain-text comment.")
        return value


class PortalLinkRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    expires_on: date
    created_at: datetime
    revoked: bool
    viewed: bool


class NewPortalLink(PortalLinkRead):
    token: str


class PortalEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    portal_link_id: UUID
    kind: PortalEventKind
    detail: str
    created_at: datetime


class PortalManagement(BaseModel):
    links: list[PortalLinkRead]
    events: list[PortalEventRead]
    decision: PortalDecision | None


class PortalQuoteSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    number: str
    expiry_date: date


class PortalQuoteIndex(BaseModel):
    quotes: list[PortalQuoteSummary]
    has_more: bool


class CustomerCharge(BaseModel):
    name: str
    amount: Decimal


class CustomerPricing(BaseModel):
    currency: str
    line_items: list[PricedItem]
    charges: list[CustomerCharge]
    subtotal: Decimal
    tax_rate: Decimal
    tax_amount: Decimal
    total: Decimal


class CustomerQuote(BaseModel):
    number: str
    title: str
    customer_name: str
    quote_date: date
    expiry_date: date
    pricing: CustomerPricing | None
    terms: list[CustomerQuoteNote]
    notes: list[CustomerQuoteNote]
    decision: PortalDecision | None


class CustomerDecision(BaseModel):
    decision: PortalDecision
