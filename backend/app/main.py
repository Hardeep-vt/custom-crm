from botocore.exceptions import BotoCoreError
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.routers.activities import router as activities_router
from app.routers.auth import router as auth_router
from app.routers.companies import router as companies_router
from app.routers.contacts import router as contacts_router
from app.routers.deals import router as deals_router
from app.routers.lead import router as lead_router
from app.routers.notifications import router as notifications_router
from app.routers.quote_activity import router as quote_activity_router
from app.routers.quote_approvals import router as quote_approvals_router
from app.routers.quote_bank_accounts import router as quote_bank_accounts_router
from app.routers.quote_catalogue import router as quote_catalogue_router
from app.routers.quote_charges import router as quote_charges_router
from app.routers.quote_drafts import PRICING_REVISION_HEADER
from app.routers.quote_drafts import router as quote_drafts_router
from app.routers.quote_email import router as quote_email_router
from app.routers.quote_extra_fields import router as quote_extra_fields_router
from app.routers.quote_imports import router as quote_imports_router
from app.routers.quote_notes import router as quote_notes_router
from app.routers.quote_portal import public as customer_quotation_router
from app.routers.quote_portal import router as quote_portal_router
from app.routers.quote_print_settings import router as quote_print_settings_router
from app.routers.quote_reminders import router as quote_reminders_router
from app.routers.quote_series import router as quote_series_router
from app.routers.quote_templates import router as quote_templates_router
from app.routers.quote_terms import router as quote_terms_router
from app.routers.tasks import router as tasks_router
from app.routers.timeline import router as timeline_router
from app.routers.users import router as users_router
from app.storage_health import check_storage_connection

settings = get_settings()

app = FastAPI(title="Custom CRM API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=[PRICING_REVISION_HEADER],
)
app.include_router(auth_router)
app.include_router(companies_router)
app.include_router(contacts_router)
app.include_router(deals_router)
app.include_router(users_router)
app.include_router(tasks_router)
app.include_router(activities_router)
app.include_router(timeline_router)
app.include_router(notifications_router)
app.include_router(lead_router)
app.include_router(quote_activity_router)
app.include_router(quote_approvals_router)
app.include_router(quote_bank_accounts_router)
app.include_router(quote_catalogue_router)
app.include_router(quote_charges_router)
app.include_router(quote_drafts_router)
app.include_router(quote_email_router)
app.include_router(quote_extra_fields_router)
app.include_router(quote_imports_router)
app.include_router(quote_notes_router)
app.include_router(quote_portal_router)
app.include_router(customer_quotation_router)
app.include_router(quote_print_settings_router)
app.include_router(quote_reminders_router)
app.include_router(quote_series_router)
app.include_router(quote_templates_router)
app.include_router(quote_terms_router)


@app.get("/")
def home() -> dict[str, str]:
    return {}


@app.get("/api/health")
def health_check() -> dict[str, str]:
    """Report that the API process is responding."""
    return {"status": "ok"}


@app.get("/api/health/database")
def database_health(db: Session = Depends(get_db)) -> dict[str, str]:
    """Verify that the API can execute a query against PostgreSQL."""
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=503,
            detail="Database connection is unavailable",
        ) from exc
    return {"status": "ok"}


@app.get("/api/health/storage")
def storage_health() -> dict[str, str]:
    """Verify that the API can access the configured object storage bucket."""
    try:
        check_storage_connection()
    except (BotoCoreError, RuntimeError) as exc:
        raise HTTPException(
            status_code=503,
            detail="Object Storage connection is unavailable",
        ) from exc
    return {"status": "ok"}
