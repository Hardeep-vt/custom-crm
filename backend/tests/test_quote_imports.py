from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from io import BytesIO
from threading import Barrier

import pytest
from openpyxl import Workbook
from pypdf import PdfWriter
from reportlab.pdfgen import canvas
from sqlalchemy import func, select
from test_quote_series import db_session as db_session
from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.models import QuoteDraft, User
from app.quote_import_schemas import MAX_IMPORT_BYTES
from app.routers import quote_imports
from app.security import create_access_token

PATH = "/api/quote-imports"
DRAFTS = "/api/quote-drafts"
COLUMNS = (
    "Quote Number,Company,Title,Quote Type,Quote Date,Expiry Date,Currency,"
    "Subtotal,Discount,Fees,Tax,Total,Terms,Description,Quantity,Unit Price"
)


def csv_data(*, reference="OLD-91", title="Imported supply quote", row_suffix=""):
    today = datetime.now(UTC).date()
    expiry = today + timedelta(days=12)
    return (
        f"{COLUMNS}\n{reference},Example Customer,{title},product,{today},{expiry},USD,"
        f'100,10,5,6,101,"Payment within 30 days",Filter,2,50\n{row_suffix}'
    ).encode()


def upload(client, auth, filename, body):
    return client.post(
        PATH,
        headers={**auth, "X-Filename": filename, "Content-Type": "application/octet-stream"},
        content=body,
    )


def confirm(client, auth, batch, rows=None, *, confirmed=True):
    return client.post(
        f"{PATH}/{batch['id']}/confirm",
        headers=auth,
        json={"rows": batch["rows"] if rows is None else rows, "confirmed": confirmed},
    )


def pdf_file(lines=(), *, encrypted=False):
    if encrypted:
        writer = PdfWriter()
        writer.add_blank_page(width=612, height=792)
        writer.encrypt("test-password")
        output = BytesIO()
        writer.write(output)
        return output.getvalue()
    output = BytesIO()
    document = canvas.Canvas(output)
    for index, line in enumerate(lines):
        document.drawString(40, 760 - index * 18, line)
    document.showPage()
    document.save()
    return output.getvalue()


def test_csv_preview_review_confirmation_and_history(template_client, db_session):
    client, auth, company_id = template_client
    latest = datetime.now(UTC).date()
    suffix = f"OLD-92,Example Customer,Second quote,service,{latest},{latest},USD,,,,,80\n"
    preview = upload(client, auth["lead"], "old-quotes.csv", csv_data(row_suffix=suffix))
    assert preview.status_code == 201, preview.text
    batch = preview.json()
    assert batch["status"] == "review" and batch["row_count"] == 2 and not batch["issues"]
    assert db_session.scalar(select(func.count()).select_from(QuoteDraft)) == 0
    assert batch["rows"][0]["company_id"] == company_id
    assert batch["rows"][0]["items"][0]["description"] == "Filter"
    assert client.get(f"{PATH}/{batch['id']}", headers=auth["lead"]).json()["rows"] == batch["rows"]
    assert confirm(client, auth["lead"], batch, confirmed=False).status_code == 422

    rows = [{**batch["rows"][0], "total": "999"}, batch["rows"][1]]
    invalid_rows = client.post(
        f"{PATH}/{batch['id']}/review", headers=auth["lead"], json={"rows": rows}
    )
    assert invalid_rows.status_code == 200 and invalid_rows.json()[0]["row"] == 2
    assert confirm(client, auth["lead"], batch, rows).status_code == 422
    assert db_session.scalar(select(func.count()).select_from(QuoteDraft)) == 0
    assert confirm(client, auth["lead"], batch, [{**rows[0], "row": 999}]).status_code == 422

    rows[0] = {**batch["rows"][0], "title": "Corrected quote title"}
    result = confirm(client, auth["lead"], batch, rows)
    assert result.status_code == 200, result.text
    saved = result.json()
    assert saved["status"] == "imported" and saved["imported_count"] == 2
    assert saved["rows"] == []
    assert confirm(client, auth["lead"], batch, rows).json()["quotes"] == saved["quotes"]
    assert db_session.scalar(select(func.count()).select_from(QuoteDraft)) == 2
    first, second = saved["quotes"]
    assert first["number"] != second["number"] and first["source_number"] == "OLD-91"
    quote = client.get(f"{DRAFTS}/{first['id']}", headers=auth["lead"]).json()
    assert quote["status"] == "draft" and quote["title"] == "Corrected quote title"
    assert (
        quote["source_number"] == "OLD-91" and quote["imported_terms"] == "Payment within 30 days"
    )
    assert quote["pricing"]["total"] == "101.00"
    assert quote["pricing"]["line_items"][0]["amount"] == "100.00"
    assert quote["pricing"]["tax_amount"] == "6.00"
    assert client.get(PATH, headers=auth["lead"]).json()["batches"][0]["imported_count"] == 2

    issued = client.post(f"{DRAFTS}/{first['id']}/issue", headers=auth["lead"])
    assert issued.status_code == 200, issued.text
    pdf = client.get(f"{DRAFTS}/{first['id']}/quotation.pdf", headers=auth["lead"])
    assert b"Payment within 30 days" in pdf.content


def test_excel_dates_and_formula_correction(template_client):
    client, auth, _ = template_client
    today = datetime.now(UTC).date()
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Quotations"
    sheet.append(
        ["Company", "Title", "Quote Type", "Quote Date", "Expiry Date", "Currency", "Total"]
    )
    sheet.append(["Example Customer", "Excel quote", "service", today, today, "EUR", "=42+8"])
    workbook.create_sheet("Other")
    output = BytesIO()
    workbook.save(output)
    response = upload(client, auth["lead"], "quotes.xlsx", output.getvalue())
    assert response.status_code == 201, response.text
    batch = response.json()
    row = batch["rows"][0]
    assert row["quote_date"] == today.isoformat() and row["total"] == ""
    assert any("Formula cells" in warning for warning in batch["warnings"])
    assert any("Quotations" in warning for warning in batch["warnings"])
    row["total"] = "50.00"
    result = confirm(client, auth["lead"], batch)
    assert result.status_code == 200, result.text
    assert result.json()["quotes"][0]["title"] == "Excel quote"


def test_pdf_extraction_and_confirmation(template_client):
    client, auth, _ = template_client
    today = datetime.now(UTC).date()
    pdf = pdf_file(
        [
            "Title: Maintenance proposal",
            "Quote Number: ACME-005",
            "Customer: Example Customer",
            "Quote Type: service",
            f"Quote Date: {today:%d %b %Y}",
            f"Valid Through: {today:%d %b %Y}",
            "Grand total USD 125.50",
            "Terms: Deposit due on acceptance",
        ]
    )
    preview = upload(client, auth["lead"], "proposal.pdf", pdf)
    assert preview.status_code == 201, preview.text
    batch = preview.json()
    row = batch["rows"][0]
    assert not batch["issues"]
    assert row["total"] == "125.50" and row["currency"] == "USD"
    assert row["terms"] == "Deposit due on acceptance"
    assert row["source_number"] == "ACME-005" and row["title"] == "Maintenance proposal"
    assert "Review" not in batch["text_excerpt"] and "ACME-005" in batch["text_excerpt"]
    assert confirm(client, auth["lead"], batch).status_code == 200


def test_unlabeled_pdf_requires_manual_correction(template_client, db_session):
    client, auth, _ = template_client
    response = upload(client, auth["lead"], "unstructured.pdf", pdf_file(["Consulting project A"]))
    assert response.status_code == 201
    batch = response.json()
    assert batch["issues"] and batch["rows"][0]["title"] == ""
    assert confirm(client, auth["lead"], batch).status_code == 422
    assert db_session.scalar(select(func.count()).select_from(QuoteDraft)) == 0


@pytest.mark.parametrize(
    ("filename", "body", "status"),
    [
        ("empty.csv", b"", 422),
        ("invalid.csv", b'Title,Company\n"Unclosed,Example', 422),
        ("binary.csv", b"Title\n\xf1", 422),
        ("headers.csv", b"Title,Quote Title\nFirst,Second", 422),
        ("too-many.csv", b"Title\n" + b"Quote\n" * 101, 422),
        ("wrong.pdf", b"Title\nNot PDF", 422),
        ("corrupt.pdf", b"%PDF-1.7\nInvalid", 422),
        ("image.pdf", pdf_file(), 422),
        ("protected.pdf", pdf_file(encrypted=True), 422),
        ("wrong.xlsx", b"PK\x03\x04", 422),
        ("wrong.xls", b"csv data", 422),
        ("wrong.exe", b"MZ", 415),
    ],
)
def test_invalid_uploads_are_reported_and_recorded(template_client, filename, body, status):
    client, auth, _ = template_client
    response = upload(client, auth["lead"], filename, body)
    assert response.status_code == status, response.text
    entry = client.get(PATH, headers=auth["lead"]).json()["batches"][0]
    assert entry["status"] == "failed" and entry["filename"] == filename
    assert entry["error"] == response.json()["detail"]


def test_size_limit_for_fixed_and_streamed_uploads(template_client):
    client, auth, _ = template_client
    response = upload(client, auth["lead"], "large.pdf", b"x" * (MAX_IMPORT_BYTES + 1))
    assert response.status_code == 413
    stream = client.post(
        PATH,
        headers={**auth["lead"], "X-Filename": "streamed.csv"},
        content=iter((b"x" * MAX_IMPORT_BYTES, b"x")),
    )
    assert stream.status_code == 413
    assert all(
        entry["status"] == "failed"
        for entry in client.get(PATH, headers=auth["lead"]).json()["batches"]
    )


def test_import_reads_generated_quotation_pdf(template_client):
    client, auth, company = template_client
    quote = client.post(
        DRAFTS,
        headers=auth["rep"],
        json={
            **default_payload(company),
            "line_items": [
                {"description": "Filter", "quantity": "2", "unit_price": "50"},
                {"description": "Service", "quantity": "1", "unit_price": "10"},
            ],
        },
    ).json()
    quote_url = f"{DRAFTS}/{quote['id']}"
    assert client.post(quote_url + "/issue", headers=auth["rep"]).status_code == 200
    pdf = client.get(quote_url + "/quotation.pdf", headers=auth["rep"])
    response = upload(client, auth["lead"], "crm-quote.pdf", pdf.content)
    assert response.status_code == 201, response.text
    batch = response.json()
    row = batch["rows"][0]
    assert row["source_number"] == quote["number"] and row["title"] == quote["title"]
    assert row["quote_date"] == quote["quote_date"] and row["expiry_date"] == quote["expiry_date"]
    assert row["company_id"] == company and row["total"] == "110.00"
    assert row["items"] == [
        {"description": "Filter", "quantity": "2", "unit_price": "50.00"},
        {"description": "Service", "quantity": "1", "unit_price": "10.00"},
    ]
    assert confirm(client, auth["lead"], batch, [{**row, "kind": "mixed"}]).status_code == 422


def test_authorization_and_history_ownership(template_client, db_session):
    client, auth, _ = template_client
    assert client.get(PATH).status_code == 401
    assert upload(client, auth["rep"], "quotes.csv", csv_data()).status_code == 403
    batch = upload(client, auth["lead"], "quotes.csv", csv_data()).json()
    assert confirm(client, auth["rep"], batch).status_code == 403
    new_lead = User(
        name="Another lead",
        email="lead2@imports.test",
        password_hash="unused",
        role="lead",
        team="sales",
    )
    db_session.add(new_lead)
    db_session.commit()
    other = {"Authorization": f"Bearer {create_access_token(new_lead.id)}"}
    assert client.get(PATH, headers=other).json()["batches"] == []
    assert client.get(f"{PATH}/{batch['id']}", headers=other).status_code == 404
    assert confirm(client, other, batch).status_code == 404


def test_duplicate_detection_for_existing_crm_quotes_and_repeated_files(template_client):
    client, auth, company = template_client
    original = client.post(DRAFTS, headers=auth["rep"], json=default_payload(company)).json()
    original_reference = upload(
        client, auth["lead"], "same-quote.csv", csv_data(reference=original["number"].lower())
    ).json()
    assert original_reference["issues"][0]["duplicate"] is True
    assert confirm(client, auth["lead"], original_reference).status_code == 422
    first = upload(client, auth["lead"], "quote.csv", csv_data()).json()
    assert confirm(client, auth["lead"], first).status_code == 200
    second = upload(client, auth["lead"], "renamed.csv", csv_data()).json()
    assert second["issues"][0]["duplicate"] is True
    assert "previously been imported" in second["warnings"][0]
    assert confirm(client, auth["lead"], second).status_code == 422


def test_same_amount_and_title_can_have_distinct_source_numbers(template_client):
    client, auth, _ = template_client
    data = csv_data()
    repeated = data + data.splitlines(keepends=True)[-1].replace(b"OLD-91", b"OLD-92")
    batch = upload(client, auth["lead"], "different-references.csv", repeated).json()
    assert not batch["issues"] and batch["row_count"] == 2
    assert confirm(client, auth["lead"], batch).json()["imported_count"] == 2
    no_reference = upload(client, auth["lead"], "no-reference.csv", csv_data(reference="")).json()
    assert no_reference["issues"][0]["duplicate"] is True


def test_review_can_supply_required_custom_quote_fields(template_client):
    client, auth, _ = template_client
    field = client.post(
        "/api/quote-extra-fields",
        headers=auth["lead"],
        json={"label": "Customer PO", "field_type": "text", "required": True},
    ).json()
    batch = upload(client, auth["lead"], "po.csv", csv_data()).json()
    assert batch["issues"][0]["message"] == "Customer PO: This field is required."
    corrected = [{**batch["rows"][0], "extra_field_values": {field["id"]: "PO-12"}}]
    result = confirm(client, auth["lead"], batch, corrected)
    assert result.status_code == 200, result.text
    quote_id = result.json()["quotes"][0]["id"]
    quote = client.get(f"{DRAFTS}/{quote_id}", headers=auth["lead"]).json()
    assert quote["extra_fields"][0]["value"] == "PO-12"


def test_simultaneous_confirmations_do_not_create_duplicate_quotes(
    template_client, db_session, monkeypatch
):
    client, auth, _ = template_client
    batches = [
        upload(client, auth["lead"], f"upload-{index}.csv", csv_data()).json() for index in range(2)
    ]
    barrier = Barrier(2, timeout=10)
    original_lock = quote_imports.lock_series

    def concurrent_lock(db):
        barrier.wait()
        return original_lock(db)

    monkeypatch.setattr(quote_imports, "lock_series", concurrent_lock)
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda batch: confirm(client, auth["lead"], batch), batches))
    assert sorted(response.status_code for response in responses) == [200, 422]
    assert db_session.scalar(select(func.count()).select_from(QuoteDraft)) == 1
