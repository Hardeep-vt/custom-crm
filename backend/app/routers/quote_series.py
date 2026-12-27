from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_db
from app.quote_series_schemas import QuoteSeriesConfiguration, QuoteSeriesSettings
from app.security import require_lead
from app.services.quote_series import lock_series, preview_series, series_settings

router = APIRouter(
    prefix="/api/quote-settings/document-series",
    tags=["quote-document-series"],
    dependencies=[Depends(require_lead)],
)
Db = Annotated[Session, Depends(get_db)]


@router.get("")
def get_document_series(db: Db) -> QuoteSeriesConfiguration:
    return preview_series(db, series_settings(db))


@router.post("/preview")
def preview_document_series(settings: QuoteSeriesSettings, db: Db) -> QuoteSeriesConfiguration:
    return preview_series(db, settings)


@router.put("")
def save_document_series(settings: QuoteSeriesSettings, db: Db) -> QuoteSeriesConfiguration:
    record = lock_series(db)
    record.data = settings.model_dump(mode="json")
    result = preview_series(db, settings)
    db.commit()
    return result
