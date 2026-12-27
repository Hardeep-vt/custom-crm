from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import case, func, select, true
from sqlalchemy.orm import Session

from app.models.quote_setting import QuoteSetting
from app.quote_template_schemas import QuoteKind, QuoteTemplateInput

TEMPLATE_FEATURE = "templates"
DEFAULT_FEATURE = "quote_template_default"
LEGACY_KIND = {"Products": "product", "Services": "service"}


def stored_template(record: QuoteSetting) -> QuoteTemplateInput:
    data = record.data
    values = {key: data[key] for key in QuoteTemplateInput.model_fields if key in data}
    values.setdefault("kind", LEGACY_KIND.get(data.get("category"), "mixed"))
    if "introduction" in data:
        values.setdefault("header", data["introduction"][:500])
    return QuoteTemplateInput.model_validate(values)


def template_kind_column():
    return func.coalesce(
        QuoteSetting.data["kind"].as_string(),
        case(LEGACY_KIND, value=QuoteSetting.data["category"].as_string(), else_="mixed"),
    )


def template_active_column():
    return func.coalesce(QuoteSetting.data["active"].as_boolean(), true())


def template_record(db: Session, template_id: UUID, *, lock: bool = False) -> QuoteSetting:
    query = select(QuoteSetting).where(
        QuoteSetting.feature == TEMPLATE_FEATURE,
        QuoteSetting.id == template_id,
    )
    record = db.scalar(query.with_for_update() if lock else query)
    if record is None:
        raise HTTPException(404, "Quote template not found.")
    return record


def default_record(db: Session, kind: QuoteKind, *, lock: bool = False) -> QuoteSetting | None:
    query = select(QuoteSetting).where(
        QuoteSetting.feature == DEFAULT_FEATURE,
        QuoteSetting.key == kind,
    )
    return db.scalar(query.with_for_update() if lock else query)


def clear_default(db: Session, record: QuoteSetting) -> None:
    default = default_record(db, stored_template(record).kind, lock=True)
    if default and default.data["id"] == str(record.id):
        default.data = {"id": None}


def default_template_id(db: Session, kind: QuoteKind) -> UUID | None:
    default = default_record(db, kind)
    if default is not None:
        return UUID(default.data["id"]) if default.data["id"] else None
    return db.scalar(
        select(QuoteSetting.id)
        .where(
            QuoteSetting.feature == TEMPLATE_FEATURE,
            template_kind_column() == kind,
            template_active_column().is_(True),
            QuoteSetting.data["default"].as_boolean().is_(True),
        )
        .order_by(QuoteSetting.created_at, QuoteSetting.id)
        .limit(1)
    )


def resolve_template(
    db: Session,
    kind: QuoteKind,
    template_id: UUID | None,
) -> QuoteSetting | None:
    if template_id is None:
        template_id = default_template_id(db, kind)
        if template_id is None:
            return None
    record = template_record(db, template_id, lock=True)
    if not record.data.get("active", True) or stored_template(record).kind != kind:
        raise HTTPException(422, "Choose an active template for this quotation type.")
    return record
