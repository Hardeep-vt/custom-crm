from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictFloat,
    StrictInt,
    StrictStr,
    StringConstraints,
    model_validator,
)

ExtraFieldType = Literal["text", "number", "date", "dropdown", "checkbox"]
ExtraFieldValue = StrictStr | StrictInt | StrictFloat | StrictBool | None
DropdownOption = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=120, pattern=r"^[^\r\n]+$"),
]


class ExtraFieldInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    label: str = Field(min_length=1, max_length=120)
    field_type: ExtraFieldType
    help_text: str = Field("", max_length=500)
    required: StrictBool = False
    sort_order: int = Field(0, strict=True, ge=0, le=9999)
    active: StrictBool = True
    options: list[DropdownOption] = Field(default_factory=list, max_length=50)

    @model_validator(mode="after")
    def validate_options(self):
        if self.field_type == "dropdown":
            if not self.options:
                raise ValueError("Enter at least one dropdown option.")
            if len(set(self.options)) != len(self.options):
                raise ValueError("Dropdown options must be unique.")
        elif self.options:
            raise ValueError("Options are available for dropdown fields only.")
        return self


class ExtraFieldDefinition(ExtraFieldInput):
    id: UUID


class ExtraFieldSnapshot(BaseModel):
    id: UUID
    label: str
    field_type: ExtraFieldType
    value: ExtraFieldValue
