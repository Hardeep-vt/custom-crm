from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.quote_bank_schemas import BankPaymentInstructions
from app.quote_charge_schemas import QuotePricing

NoteVisibility = Literal["internal", "customer"]
NoteStatus = Literal["active", "inactive"]


class NoteInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    title: str = Field(min_length=1, max_length=160)
    content: str = Field(min_length=1, max_length=10000)
    visibility: NoteVisibility = "internal"


class NoteOption(BaseModel):
    id: UUID
    title: str
    visibility: NoteVisibility
    is_default: bool


class SavedNote(NoteInput):
    id: UUID
    active: bool
    is_default: bool


class NoteSnapshot(NoteInput):
    id: UUID


class CustomerQuoteNote(BaseModel):
    title: str
    content: str


class CustomerQuoteDocument(BaseModel):
    number: str
    title: str
    customer_name: str
    quote_date: date
    notes: list[CustomerQuoteNote] = Field(default_factory=list)
    quotation: bool = False
    expiry_date: date | None = None
    pricing: QuotePricing | None = None
    bank_account: BankPaymentInstructions | None = None
    terms: list[CustomerQuoteNote] = Field(default_factory=list)
