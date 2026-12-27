from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.quote_setting import QuoteSetting
from app.quote_print_schemas import QuotePrintSettings
from app.security import current_user, require_lead
from app.services.quote_print import (
    load_print_settings,
    read_branding_payload,
    render_quote_preview,
)

router = APIRouter(prefix="/api/quote-settings/print", tags=["quote-print-settings"])
Db = Annotated[Session, Depends(get_db)]


async def read_settings_payload(request: Request) -> QuotePrintSettings:
    return await read_branding_payload(request, QuotePrintSettings)


SettingsBody = Annotated[QuotePrintSettings, Depends(read_settings_payload)]


@router.get("", dependencies=[Depends(current_user)])
def get_print_settings(db: Db, response: Response) -> QuotePrintSettings:
    response.headers["Cache-Control"] = "no-store"
    return load_print_settings(db)


@router.put("", dependencies=[Depends(require_lead)])
def save_print_settings(settings: SettingsBody, db: Db, response: Response) -> QuotePrintSettings:
    data = settings.model_dump(mode="json")
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
    db.execute(
        insert(QuoteSetting)
        .values(feature="print", key="default", data=data)
        .on_conflict_do_update(
            index_elements=[QuoteSetting.feature, QuoteSetting.key],
            set_={"data": data, "updated_at": func.now()},
        ),
    )
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return settings


def preview_response(settings: QuotePrintSettings) -> Response:
    return Response(
        render_quote_preview(settings),
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'inline; filename="quote-preview.pdf"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/preview", dependencies=[Depends(current_user)])
def preview_saved_document(db: Db) -> Response:
    return preview_response(load_print_settings(db))


@router.post("/preview", dependencies=[Depends(require_lead)])
def preview_draft_document(settings: SettingsBody) -> Response:
    return preview_response(settings)
