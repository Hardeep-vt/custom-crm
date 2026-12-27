from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.quote_approval_schemas import ApprovalStatus
from app.quote_bank_schemas import BankAccountOption
from app.quote_charge_schemas import QuotePricing, QuotePricingInput
from app.quote_extra_field_schemas import ExtraFieldSnapshot, ExtraFieldValue
from app.quote_note_schemas import NoteSnapshot
from app.quote_print_schemas import QuoteBranding
from app.quote_terms_schemas import AgreementOption, TermsSnapshot

QuoteKind = Literal["product", "service", "mixed"]
QuoteStatus = Literal["draft", "issued", "sent", "responded"]
ItemLayout = Literal["detailed", "simple"]


class QuoteTemplateInput(QuoteBranding):
    name: str = Field(min_length=1, max_length=120)
    description: str = Field("", max_length=600)
    kind: QuoteKind = "mixed"
    item_layout: ItemLayout = "detailed"
    show_terms: bool = True


class QuoteTemplate(QuoteTemplateInput):
    id: UUID
    active: bool
    is_default: bool


class QuoteTemplateOption(BaseModel):
    id: UUID
    name: str
    is_default: bool


class QuoteTemplateSummary(QuoteTemplateOption):
    description: str
    kind: QuoteKind
    active: bool


class TemplateActivation(BaseModel):
    active: bool


class QuoteDraftInput(QuotePricingInput):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    company_id: UUID
    contact_id: UUID | None = None
    kind: QuoteKind
    template_id: UUID | None = None
    deal_id: UUID | None = None
    term_ids: list[UUID] | None = Field(None, max_length=30)
    note_ids: list[UUID] | None = Field(None, max_length=30)
    agreement_version_id: UUID | None = None
    bank_account_id: UUID | None = None
    pricing_revision: str | None = Field(None, pattern=r"^[0-9a-f]{64}$")
    extra_field_values: dict[UUID, ExtraFieldValue] = Field(default_factory=dict)
    quote_date: date
    expiry_date: date

    @model_validator(mode="after")
    def validate_dates(self):
        if self.expiry_date < self.quote_date:
            raise ValueError("Expiry cannot be before the quote date.")
        return self


class QuoteDraftRead(BaseModel):
    id: UUID
    title: str
    company_id: UUID
    company_name: str
    owner_name: str
    kind: QuoteKind
    quote_date: date
    expiry_date: date
    created_at: datetime
    issued_at: datetime | None = None
    sent_at: datetime | None = None
    responded_at: datetime | None = None
    is_expired: bool
    can_issue: bool
    approval_required: bool
    approval_status: ApprovalStatus | None = None
    can_mark_sent: bool
    template_name: str | None
    status: QuoteStatus = "draft"
    number: str | None = None
    deal_id: UUID | None = None
    deal_name: str | None = None
    contact_id: UUID | None = None
    contact_name: str | None = None
    currency: str
    total: Decimal
    terms: list[TermsSnapshot] = Field(default_factory=list)
    notes: list[NoteSnapshot] = Field(default_factory=list)
    agreement: AgreementOption | None = None
    pricing: QuotePricing | None = None
    bank_account: BankAccountOption | None = None
    extra_fields: list[ExtraFieldSnapshot] = Field(default_factory=list)
    source_number: str | None = None
    imported_terms: str = ""


class QuoteListItem(BaseModel):
    id: UUID
    number: str | None
    title: str
    company_name: str
    owner_name: str
    status: QuoteStatus
    quote_date: date
    expiry_date: date
    total: Decimal
    currency: str


class QuoteListRead(BaseModel):
    items: list[QuoteListItem]
    total: int
    offset: int
    limit: int
