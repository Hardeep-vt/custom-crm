import re

from pydantic import BaseModel, ConfigDict, Field, model_validator

MAX_SEQUENCE_NUMBER = 999_999_999
NUMBER_FORMAT = re.compile(r"(?:[A-Za-z0-9._/-]|\{(?:prefix|year|number)\})+")


class QuoteSeriesSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)

    prefix: str = Field("QT", min_length=1, max_length=20, pattern=r"^[A-Za-z0-9]+$")
    year_based: bool = True
    starting_number: int = Field(1, ge=1, le=MAX_SEQUENCE_NUMBER)
    increment: int = Field(1, ge=1, le=1_000_000)
    padding: int = Field(6, ge=1, le=12)
    number_format: str = Field("{prefix}-{year}-{number}", min_length=1, max_length=80)

    @model_validator(mode="after")
    def validate_format(self):
        pattern = self.number_format
        if not NUMBER_FORMAT.fullmatch(pattern):
            raise ValueError(
                "Use supported placeholders, letters, digits, or separators (- . _ /)."
            )
        if pattern.count("{prefix}") != 1 or pattern.count("{number}") != 1:
            raise ValueError("Include {prefix} and {number} exactly once in the number format.")
        if self.year_based and pattern.count("{year}") != 1:
            raise ValueError("Include {year} exactly once for yearly numbering.")
        if not self.year_based and "{year}" in pattern:
            raise ValueError("Remove {year} for continuous numbering.")
        if len(self.render_number("9999", MAX_SEQUENCE_NUMBER)) > 48:
            raise ValueError("The formatted quote number cannot exceed 48 characters.")
        return self

    def render_number(self, period: str, sequence: int) -> str:
        return self.number_format.format(
            prefix=self.prefix, year=period, number=str(sequence).zfill(self.padding)
        )


class QuoteSeriesConfiguration(BaseModel):
    settings: QuoteSeriesSettings
    next_quote_number: str | None
