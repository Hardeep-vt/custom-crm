from sqlalchemy.orm import Session

from app.models import Company
from app.quote_note_schemas import CustomerQuoteDocument, CustomerQuoteNote
from app.quote_print_schemas import QuotePrintSettings
from app.quote_terms_schemas import TERM_FIELDS
from app.services.quote_bank_accounts import payment_instructions
from app.services.quote_notes import customer_quote_notes
from app.services.quote_print import load_print_settings, render_quote_preview


def quotation_document(
    db: Session, snapshot: dict, company: Company, *, for_pdf: bool = False
) -> tuple[QuotePrintSettings, CustomerQuoteDocument]:
    details = snapshot["details"]
    settings = load_print_settings(db)
    template = details.get("template") or {}
    if template:
        overrides = {
            key: template[key]
            for key in ("header", "footer", "terms", "show_terms")
            if key in template
        }
        settings = settings.model_copy(
            update={**overrides, "logo": template.get("logo") or settings.logo}
        )
    bank = details.get("bank_account") if for_pdf and settings.show_bank_details else None
    document = CustomerQuoteDocument(
        number=snapshot["number"],
        title=snapshot["title"],
        customer_name=snapshot.get("company_name", company.name),
        quote_date=snapshot["quote_date"],
        expiry_date=snapshot["expiry_date"],
        quotation=True,
        pricing=details.get("pricing"),
        bank_account=payment_instructions(bank) if bank else None,
        notes=customer_quote_notes(db, details.get("notes", [])),
        terms=[
            CustomerQuoteNote(
                title=term["name"],
                content="\n".join(term[key] for key in TERM_FIELDS if term.get(key)),
            )
            for term in details.get("terms", [])
        ],
    )
    if details.get("imported_terms"):
        document.terms.append(
            CustomerQuoteNote(title="Imported terms", content=details["imported_terms"])
        )
    return settings, document


def render_quotation_pdf(db: Session, snapshot: dict, company: Company) -> bytes:
    settings, document = quotation_document(db, snapshot, company, for_pdf=True)
    template = snapshot["details"].get("template") or {}
    return render_quote_preview(
        settings, customer_document=document, layout=template.get("item_layout", "detailed")
    )
