from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator

from app.quote_extra_field_schemas import ExtraFieldValue

MAX_IMPORT_BYTES = 5 * 1024 * 1024
MAX_IMPORT_ROWS = 100
ImportStatus = Literal["review", "failed", "imported"]


class ImportInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    @field_validator("*")
    @classmethod
    def validate_text(cls, value):
        if isinstance(value, str) and any(
            ord(character) < 32 and character not in "\r\n\t" for character in value
        ):
            raise ValueError("Quotation values must be plain text.")
        return value


class ImportItem(ImportInput):
    description: str = Field("", max_length=3000)
    quantity: str = Field("", max_length=3000)
    unit_price: str = Field("", max_length=3000)


class ImportRow(ImportInput):
    row: int = Field(ge=1)
    source_number: str = Field("", max_length=3000)
    company_name: str = Field("", max_length=3000)
    company_id: UUID | None = None
    title: str = Field("", max_length=3000)
    kind: str = Field("", max_length=3000)
    quote_date: str = Field("", max_length=3000)
    expiry_date: str = Field("", max_length=3000)
    currency: str = Field("", max_length=3000)
    subtotal: str = Field("", max_length=3000)
    discount: str = Field("", max_length=3000)
    fees: str = Field("", max_length=3000)
    tax: str = Field("", max_length=3000)
    total: str = Field("", max_length=3000)
    terms: str = Field("", max_length=3000)
    items: list[ImportItem] = Field(default_factory=list, max_length=100)
    extra_field_values: dict[UUID, ExtraFieldValue] = Field(default_factory=dict)


class ImportSelection(ImportInput):
    rows: list[ImportRow] = Field(min_length=1, max_length=MAX_IMPORT_ROWS)


class ImportConfirmation(ImportSelection):
    confirmed: StrictBool


class ImportIssue(BaseModel):
    row: int
    message: str
    duplicate: bool = False


class ImportedQuote(BaseModel):
    id: UUID
    title: str
    number: str
    source_number: str


class ImportSummary(BaseModel):
    id: UUID
    filename: str
    status: ImportStatus
    created_at: datetime
    updated_at: datetime
    row_count: int
    imported_count: int
    error: str | None = None


class ImportBatch(ImportSummary):
    rows: list[ImportRow] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    issues: list[ImportIssue] = Field(default_factory=list)
    quotes: list[ImportedQuote] = Field(default_factory=list)
    text_excerpt: str | None = None


class ImportHistory(BaseModel):
    batches: list[ImportSummary]
    has_more: bool
