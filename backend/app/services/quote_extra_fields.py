from datetime import date
from math import isfinite
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.quote_setting import QuoteSetting
from app.quote_extra_field_schemas import ExtraFieldDefinition, ExtraFieldSnapshot, ExtraFieldValue

EXTRA_FIELDS = "extra_fields"


def extra_field_definition(record: QuoteSetting) -> ExtraFieldDefinition:
    return ExtraFieldDefinition(id=record.id, **record.data)


def list_extra_fields(db: Session, *, active_only: bool = False) -> list[ExtraFieldDefinition]:
    query = select(QuoteSetting).where(QuoteSetting.feature == EXTRA_FIELDS)
    if active_only:
        query = query.where(QuoteSetting.data["active"].as_boolean().is_(True))
    query = query.order_by(
        QuoteSetting.data["sort_order"].as_integer(), QuoteSetting.created_at, QuoteSetting.id
    )
    return [extra_field_definition(record) for record in db.scalars(query)]


def validate_value(field: ExtraFieldDefinition, value: ExtraFieldValue) -> ExtraFieldValue:
    def invalid(message: str) -> HTTPException:
        return HTTPException(422, f"{field.label}: {message}")

    if value is None or (
        field.field_type == "text" and isinstance(value, str) and not value.strip()
    ):
        if field.required:
            raise invalid("This field is required.")
        return None

    match field.field_type:
        case "text":
            if not isinstance(value, str) or len(value.strip()) > 2000:
                raise invalid("Enter text up to 2,000 characters.")
            return value.strip()
        case "number":
            if type(value) not in (int, float) or (
                isinstance(value, float) and not isfinite(value)
            ):
                raise invalid("Enter a finite number.")
        case "date":
            if isinstance(value, str):
                try:
                    if date.fromisoformat(value).isoformat() == value:
                        return value
                except ValueError:
                    pass
            raise invalid("Enter a valid date in YYYY-MM-DD format.")
        case "dropdown":
            if value not in field.options:
                raise invalid("Choose one of the listed options.")
        case "checkbox":
            if not isinstance(value, bool):
                raise invalid("Enter a checkbox value of true or false.")
            if field.required and not value:
                raise invalid("This checkbox must be checked.")
    return value


def snapshot_extra_fields(db: Session, values: dict[UUID, ExtraFieldValue]) -> list[dict]:
    fields = list_extra_fields(db, active_only=True)
    if values.keys() - {field.id for field in fields}:
        raise HTTPException(422, "One or more extra fields are unknown or inactive.")
    return [
        ExtraFieldSnapshot(
            id=field.id,
            label=field.label,
            field_type=field.field_type,
            value=validate_value(field, values.get(field.id)),
        ).model_dump(mode="json")
        for field in fields
    ]
