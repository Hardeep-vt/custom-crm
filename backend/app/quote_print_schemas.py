from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

MAX_LOGO_BYTES = 2 * 1024 * 1024
MAX_LOGO_DATA_URL_LENGTH = ((MAX_LOGO_BYTES + 2) // 3) * 4 + 32


class QuoteBranding(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    logo: str | None = Field(None, max_length=MAX_LOGO_DATA_URL_LENGTH)
    header: str = Field("", max_length=500)
    footer: str = Field("", max_length=500)
    terms: str = Field("", max_length=1500)

    @field_validator("footer")
    @classmethod
    def validate_footer_lines(cls, value: str) -> str:
        if len(value.splitlines()) > 6:
            raise ValueError("Use six lines or fewer for the footer.")
        return value


class QuotePrintSettings(QuoteBranding):
    page_size: Literal["A4", "Letter"] = "A4"
    orientation: Literal["Portrait", "Landscape"] = "Portrait"
    company_name: str = Field("", max_length=160)
    company_address: str = Field("", max_length=500)
    bank_details: str = Field("", max_length=700)
    show_company: bool = True
    show_quote_number: bool = True
    show_quote_date: bool = True
    show_customer: bool = True
    show_items: bool = True
    show_subtotal: bool = True
    show_discounts: bool = True
    show_taxes: bool = True
    show_grand_total: bool = True
    show_bank_details: bool = True
    show_terms: bool = True
