from datetime import date, datetime
from string import Formatter
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

ReminderKind = Literal["expiry", "response"]
EmailStatus = Literal[
    "disabled", "not_configured", "queued", "sending", "sent", "failed", "uncertain", "cancelled"
]
Day = Annotated[int, Field(ge=1, le=365)]
TEMPLATE_FIELDS = {"quote_title", "quote_number", "expiry_date", "owner_name"}


class ReminderTemplate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    subject: str = Field(min_length=1, max_length=160)
    body: str = Field(min_length=1, max_length=3000)

    @field_validator("subject")
    @classmethod
    def single_line(cls, value: str) -> str:
        if len(value.splitlines()) != 1:
            raise ValueError("Use a single line for the subject.")
        return value

    @field_validator("subject", "body")
    @classmethod
    def allowed_placeholders(cls, value: str) -> str:
        for _, name, spec, conversion in Formatter().parse(value):
            if name is not None and (name not in TEMPLATE_FIELDS or spec or conversion):
                raise ValueError("Use only the listed reminder placeholders.")
        return value


class QuoteReminderSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool = False
    expiry_enabled: bool = True
    response_enabled: bool = True
    expiry_days: list[Day] = Field(default_factory=lambda: [3, 1], min_length=1, max_length=12)
    response_days: list[Day] = Field(default_factory=lambda: [3, 7], min_length=1, max_length=12)
    email_enabled: bool = False
    expiry_template: ReminderTemplate = Field(
        default_factory=lambda: ReminderTemplate(
            subject="Quote {quote_number} is nearing expiry",
            body=(
                "Hi {owner_name},\n\n{quote_title} is valid through {expiry_date}. "
                "Review it in the CRM."
            ),
        )
    )
    response_template: ReminderTemplate = Field(
        default_factory=lambda: ReminderTemplate(
            subject="Quote {quote_number} is awaiting a response",
            body=(
                "Hi {owner_name},\n\nFollow up on {quote_title} before it expires on {expiry_date}."
            ),
        )
    )

    @field_validator("expiry_days", "response_days")
    @classmethod
    def distinct_intervals(cls, days: list[int]) -> list[int]:
        if len(days) != len(set(days)):
            raise ValueError("Use each reminder interval only once.")
        return sorted(days)


class ReminderSettingsRead(BaseModel):
    settings: QuoteReminderSettings
    email_provider_configured: bool


class ReminderHistoryEntry(BaseModel):
    id: UUID
    quote_id: UUID
    quote_number: str
    kind: ReminderKind
    scheduled_for: date
    created_at: datetime
    subject: str
    email_status: EmailStatus
