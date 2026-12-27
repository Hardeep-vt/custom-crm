from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.quote_setting import QuoteSetting
from app.quote_template_schemas import (
    QuoteKind,
    QuoteTemplate,
    QuoteTemplateInput,
    QuoteTemplateOption,
    QuoteTemplateSummary,
    TemplateActivation,
)
from app.security import current_user, require_lead
from app.services.quote_print import (
    load_print_settings,
    read_branding_payload,
    render_quote_preview,
)
from app.services.quote_templates import (
    DEFAULT_FEATURE,
    TEMPLATE_FEATURE,
    clear_default,
    default_template_id,
    stored_template,
    template_active_column,
    template_kind_column,
    template_record,
)

router = APIRouter(prefix="/api/quote-templates", tags=["quote-templates"])
Db = Annotated[Session, Depends(get_db)]
MANAGERS = [Depends(require_lead)]


async def template_payload(request: Request) -> QuoteTemplateInput:
    return await read_branding_payload(request, QuoteTemplateInput)


TemplateBody = Annotated[QuoteTemplateInput, Depends(template_payload)]


def is_default(db: Session, record: QuoteSetting) -> bool:
    return default_template_id(db, stored_template(record).kind) == record.id


def template_read(db: Session, record: QuoteSetting) -> QuoteTemplate:
    return QuoteTemplate(
        **stored_template(record).model_dump(),
        id=record.id,
        active=record.data.get("active", True),
        is_default=is_default(db, record),
    )


def create_record(db: Session, data: dict) -> QuoteTemplate:
    record = QuoteSetting(feature=TEMPLATE_FEATURE, key=str(uuid4()), data=data)
    db.add(record)
    db.commit()
    return template_read(db, record)


@router.get("/options", dependencies=[Depends(current_user)])
def template_options(kind: QuoteKind, db: Db) -> list[QuoteTemplateOption]:
    rows = db.execute(
        select(
            QuoteSetting.id,
            QuoteSetting.data["name"].as_string(),
        )
        .where(
            QuoteSetting.feature == TEMPLATE_FEATURE,
            template_kind_column() == kind,
            template_active_column().is_(True),
        )
        .order_by(func.lower(QuoteSetting.data["name"].as_string()), QuoteSetting.id)
    )
    default_id = default_template_id(db, kind)
    return [
        QuoteTemplateOption(id=key, name=name, is_default=key == default_id) for key, name in rows
    ]


@router.get("", dependencies=MANAGERS)
def list_templates(db: Db) -> list[QuoteTemplateSummary]:
    name = QuoteSetting.data["name"].as_string()
    rows = db.execute(
        select(
            QuoteSetting.id,
            name,
            func.coalesce(QuoteSetting.data["description"].as_string(), ""),
            template_kind_column(),
            template_active_column(),
        )
        .where(QuoteSetting.feature == TEMPLATE_FEATURE)
        .order_by(func.lower(name), QuoteSetting.id)
    )
    kinds: tuple[QuoteKind, ...] = ("product", "service", "mixed")
    defaults = {default_template_id(db, kind) for kind in kinds}
    return [
        QuoteTemplateSummary(
            id=key,
            name=name,
            description=description,
            kind=kind,
            active=active,
            is_default=key in defaults,
        )
        for key, name, description, kind, active in rows
    ]


@router.post("", status_code=201, dependencies=MANAGERS)
def create_template(payload: TemplateBody, db: Db) -> QuoteTemplate:
    return create_record(db, {**payload.model_dump(mode="json"), "active": True})


@router.post("/preview", dependencies=MANAGERS)
def template_preview(payload: TemplateBody, db: Db) -> Response:
    base = load_print_settings(db)
    settings = base.model_copy(
        update={
            "logo": payload.logo or base.logo,
            "header": payload.header,
            "footer": payload.footer,
            "terms": payload.terms,
            "show_items": True,
            "show_terms": payload.show_terms,
        }
    )
    return Response(
        render_quote_preview(settings, kind=payload.kind, layout=payload.item_layout),
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'inline; filename="quote-template-preview.pdf"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/{template_id}", dependencies=MANAGERS)
def get_template(template_id: UUID, db: Db, response: Response) -> QuoteTemplate:
    response.headers["Cache-Control"] = "no-store"
    return template_read(db, template_record(db, template_id))


@router.put("/{template_id}", dependencies=MANAGERS)
def edit_template(template_id: UUID, payload: TemplateBody, db: Db) -> QuoteTemplate:
    record = template_record(db, template_id, lock=True)
    previous_kind = stored_template(record).kind
    was_default = is_default(db, record)
    if previous_kind != payload.kind:
        clear_default(db, record)
    record.data = {
        **payload.model_dump(mode="json"),
        "active": record.data.get("active", True),
        "default": previous_kind == payload.kind
        and was_default
        and record.data.get("default", False),
    }
    db.commit()
    return template_read(db, record)


@router.post("/{template_id}/duplicate", status_code=201, dependencies=MANAGERS)
def duplicate_template(template_id: UUID, db: Db) -> QuoteTemplate:
    source = template_record(db, template_id)
    return create_record(
        db,
        {
            **stored_template(source).model_dump(mode="json"),
            "name": source.data["name"][:113].rstrip() + " (copy)",
            "active": False,
        },
    )


@router.put("/{template_id}/active", dependencies=MANAGERS)
def activate_template(template_id: UUID, payload: TemplateActivation, db: Db) -> QuoteTemplate:
    record = template_record(db, template_id, lock=True)
    if not payload.active:
        clear_default(db, record)
    record.data = {
        **record.data,
        "active": payload.active,
        "default": payload.active and record.data.get("default", False),
    }
    db.commit()
    return template_read(db, record)


@router.put("/{template_id}/default", dependencies=MANAGERS)
def set_default(template_id: UUID, db: Db) -> QuoteTemplate:
    record = template_record(db, template_id, lock=True)
    if not record.data.get("active", True):
        raise HTTPException(409, "Activate this template before setting it as the default.")
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
    reference = {"id": str(record.id)}
    db.execute(
        insert(QuoteSetting)
        .values(feature=DEFAULT_FEATURE, key=stored_template(record).kind, data=reference)
        .on_conflict_do_update(
            index_elements=[QuoteSetting.feature, QuoteSetting.key],
            set_={"data": reference, "updated_at": func.now()},
        ),
    )
    db.commit()
    return template_read(db, record)
