import re
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator

from app.quote_charge_schemas import QuoteCurrency


class BankAccountFields(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    holder: str = Field(min_length=1, max_length=160)
    bank: str = Field(min_length=1, max_length=160)
    branch: str = Field("", max_length=200)
    ifsc: str = Field("", max_length=11)
    swift: str = Field("", max_length=11)
    currency: QuoteCurrency = "USD"

    @field_validator("ifsc")
    @classmethod
    def valid_ifsc(cls, value: str) -> str:
        value = value.upper()
        if value and not re.fullmatch(r"[A-Z]{4}0[A-Z0-9]{6}", value):
            raise ValueError("Enter a valid 11-character IFSC code.")
        return value

    @field_validator("swift")
    @classmethod
    def valid_swift(cls, value: str) -> str:
        value = value.upper()
        if value and not re.fullmatch(r"[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?", value):
            raise ValueError("Enter a valid 8- or 11-character SWIFT code.")
        return value


class BankAccountInput(BankAccountFields):
    account_number: SecretStr | None = Field(None, max_length=70)

    @field_validator("account_number")
    @classmethod
    def valid_account(cls, value: SecretStr | None) -> SecretStr | None:
        if value is None:
            return None
        number = re.sub(r"[ \-]", "", value.get_secret_value()).upper()
        if not re.fullmatch(r"[A-Z0-9]{6,34}", number):
            raise ValueError("Enter an account number with 6 to 34 letters or digits.")
        return SecretStr(number)


class BankAccountOption(BaseModel):
    id: UUID
    bank: str
    account_last_four: str
    currency: QuoteCurrency
    is_default: bool


class BankAccountRecord(BankAccountFields):
    id: UUID
    account_last_four: str
    active: bool
    is_default: bool


class BankPaymentInstructions(BankAccountFields):
    """Server-only representation for the selected quotation PDF."""

    account_number: str
