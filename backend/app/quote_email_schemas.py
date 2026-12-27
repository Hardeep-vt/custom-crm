from datetime import datetime
from email.errors import HeaderParseError
from email.headerregistry import Address
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

DeliveryStatus = Literal["sending", "sent", "failed", "uncertain"]


def valid_quote_email(value: str) -> str:
    try:
        address = Address(addr_spec=value)
    except (ValueError, HeaderParseError, IndexError) as exc:
        raise ValueError("Enter one valid email address.") from exc
    if (
        len(value) > 254
        or address.addr_spec != value
        or not address.username
        or "." not in address.domain
    ):
        raise ValueError("Enter one valid email address.")
    return value


class SendQuoteEmail(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    request_id: UUID
    recipient: str = Field(min_length=3, max_length=254)
    subject: str = Field(min_length=1, max_length=180)
    message: str = Field(min_length=1, max_length=5000)

    @field_validator("recipient")
    @classmethod
    def validate_recipient(cls, value: str) -> str:
        return valid_quote_email(value)

    @field_validator("subject")
    @classmethod
    def validate_subject(cls, value: str) -> str:
        if not value.isprintable():
            raise ValueError("Enter a single-line subject.")
        return value

    @field_validator("message")
    @classmethod
    def validate_message(cls, value: str) -> str:
        if any(ord(char) < 32 and char not in "\r\n\t" for char in value):
            raise ValueError("Enter a plain-text message.")
        return value


class QuoteEmailReceipt(BaseModel):
    request_id: UUID
    recipient: str
    status: DeliveryStatus
    attempted_at: datetime


class QuoteRecipient(BaseModel):
    id: UUID
    name: str
    email: str
    contact_id: UUID | None


class QuoteEmailOptions(BaseModel):
    configured: bool
    can_send: bool
    recipient: str
    subject: str
    message: str
    latest: QuoteEmailReceipt | None = None
    recipients: list[QuoteRecipient] = Field(default_factory=list)
