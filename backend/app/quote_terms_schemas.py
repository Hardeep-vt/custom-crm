from datetime import date
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

TERM_FIELDS = ("payment", "delivery", "cancellation", "warranty", "validity")


class SettingsInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class TermsContent(SettingsInput):
    name: str = Field(min_length=1, max_length=120)
    payment: str = Field("", max_length=3000)
    delivery: str = Field("", max_length=3000)
    cancellation: str = Field("", max_length=3000)
    warranty: str = Field("", max_length=3000)
    validity: str = Field("", max_length=3000)


class TermsInput(TermsContent):
    @model_validator(mode="after")
    def require_content(self):
        if not any(getattr(self, field) for field in TERM_FIELDS):
            raise ValueError("Enter at least one condition.")
        return self


class TermsRecord(TermsContent):
    id: UUID
    active: bool
    is_default: bool


class TermsOption(BaseModel):
    id: UUID
    name: str
    is_default: bool


class Activation(SettingsInput):
    active: bool


class AgreementInput(SettingsInput):
    name: str = Field(min_length=1, max_length=160)
    effective_date: date
    expiry_date: date | None = None
    text: str = Field(min_length=1, max_length=30000)

    @model_validator(mode="after")
    def validate_dates(self):
        if self.expiry_date and self.expiry_date < self.effective_date:
            raise ValueError("Agreement expiry cannot be before its effective date.")
        return self


class AgreementOption(BaseModel):
    id: UUID
    name: str
    version: int
    effective_date: date
    expiry_date: date | None


class AgreementRecord(AgreementInput):
    id: UUID
    agreement_id: UUID
    company_id: UUID
    version: int
    active: bool


class TermsSnapshot(BaseModel):
    id: UUID
    name: str
    payment: str = ""
    delivery: str = ""
    cancellation: str = ""
    warranty: str = ""
    validity: str = ""


class QuoteTermsOptions(BaseModel):
    terms: list[TermsOption]
    agreements: list[AgreementOption]
