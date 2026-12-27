from datetime import UTC, datetime
from typing import Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.quote_email_schemas import valid_quote_email


class QuoteRecipientInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    contact_id: UUID | None = None
    name: str = Field("", max_length=240)
    email: str | None = Field(default=None, max_length=254)

    @field_validator("name")
    @classmethod
    def single_line_name(cls, value: str) -> str:
        if value and not value.isprintable():
            raise ValueError("Enter a single-line name.")
        return value

    @model_validator(mode="after")
    def choose_contact_or_address(self) -> Self:
        if self.contact_id:
            if self.email or self.name:
                raise ValueError("Choose a company contact or enter an email address.")
        elif self.email:
            self.email = valid_quote_email(self.email)
        else:
            raise ValueError("Choose a company contact or enter an email address.")
        return self


class QuoteActivityNote(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    note: str = Field(min_length=1, max_length=2000)

    @field_validator("note")
    @classmethod
    def plain_text(cls, value: str) -> str:
        if any(ord(char) < 32 and char not in "\r\n\t" for char in value):
            raise ValueError("Enter a plain-text note.")
        return value


class QuoteActivityItem(BaseModel):
    id: str
    kind: str
    occurred_at: datetime
    actor_name: str | None = None
    detail: str | None = None

    @field_validator("occurred_at")
    @classmethod
    def ensure_timezone(cls, value: datetime) -> datetime:
        return value if value.tzinfo is not None else value.replace(tzinfo=UTC)


class QuoteActivityPage(BaseModel):
    items: list[QuoteActivityItem]
    has_more: bool
