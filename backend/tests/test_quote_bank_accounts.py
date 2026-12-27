from uuid import UUID

import pytest
from cryptography.fernet import Fernet
from pydantic import SecretStr
from sqlalchemy import select
from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.config import get_settings
from app.models import QuoteSetting, QuoteVersion
from app.services import quote_bank_accounts

PATH = "/api/quote-bank-accounts"
DRAFTS = "/api/quote-drafts"
NUMBER = "001234567890"
ACCOUNT = {
    "holder": "Example Issuing Company",
    "bank": "Example Bank",
    "account_number": NUMBER,
    "ifsc": "abcd0123456",
    "swift": "ABCDINBB",
    "branch": "Main Branch",
    "currency": "USD",
}


@pytest.fixture(autouse=True)
def bank_key(monkeypatch):
    key = Fernet.generate_key().decode()
    monkeypatch.setattr(
        quote_bank_accounts,
        "get_settings",
        lambda: get_settings().model_copy(
            update={"quote_bank_account_key": SecretStr(key)},
        ),
    )


def test_bank_management_masks_numbers_and_persists_edits(template_client, db_session):
    client, auth, company = template_client
    created = client.post(PATH, headers=auth["lead"], json=ACCOUNT)
    assert created.status_code == 201, created.text
    assert NUMBER not in created.text
    assert created.headers["cache-control"] == "no-store"
    account = created.json()
    assert account["account_last_four"] == "7890" and account["ifsc"] == "ABCD0123456"
    row = db_session.get(QuoteSetting, UUID(account["id"]))
    original_ciphertext = row.data["encrypted_number"]
    assert NUMBER not in str(row.data)
    assert (
        quote_bank_accounts.account_cipher().decrypt(original_ciphertext.encode()).decode()
        == NUMBER
    )
    resource = f"{PATH}/{account['id']}"

    updated = client.put(
        resource,
        headers=auth["lead"],
        json={
            **ACCOUNT,
            "account_number": None,
            "branch": "New Branch",
        },
    )
    assert updated.status_code == 200
    db_session.refresh(row)
    assert row.data["encrypted_number"] == original_ciphertext
    assert updated.json()["branch"] == "New Branch"
    assert client.put(resource + "/default", headers=auth["lead"]).json()["is_default"]
    eur = client.post(PATH, headers=auth["lead"], json={**ACCOUNT, "currency": "EUR"}).json()
    assert client.put(f"{PATH}/{eur['id']}/default", headers=auth["lead"]).json()["is_default"]
    listing = client.get(PATH, headers=auth["lead"])
    assert {entry["currency"] for entry in listing.json() if entry["is_default"]} == {"USD", "EUR"}
    assert NUMBER not in listing.text and "encrypted_number" not in listing.text

    inactive = client.put(resource + "/active", headers=auth["lead"], json={"active": False})
    assert inactive.status_code == 200
    assert not inactive.json()["active"] and not inactive.json()["is_default"]
    assert client.put(resource + "/default", headers=auth["lead"]).status_code == 409
    assert client.get(PATH + "/options", headers=auth["rep"]).json() == []
    assert (
        client.post(
            DRAFTS,
            headers=auth["rep"],
            json={
                **default_payload(company),
                "bank_account_id": account["id"],
            },
        ).status_code
        == 422
    )
    assert (
        client.get(PATH + "/options?currency=EUR", headers=auth["rep"]).json()[0]["id"] == eur["id"]
    )


def test_selection_and_pdf_use_the_encrypted_snapshot(template_client, db_session):
    client, auth, company = template_client
    account = client.post(PATH, headers=auth["lead"], json=ACCOUNT).json()
    resource = f"{PATH}/{account['id']}"
    assert client.put(resource + "/default", headers=auth["lead"]).status_code == 200
    options = client.get(PATH + "/options", headers=auth["rep"])
    assert options.json()[0]["is_default"]
    assert set(options.json()[0]) == {"id", "bank", "account_last_four", "currency", "is_default"}
    assert NUMBER not in options.text

    no_selection = client.post(DRAFTS, headers=auth["rep"], json=default_payload(company))
    assert no_selection.status_code == 201 and no_selection.json()["bank_account"] is None
    bad_currency = client.post(
        DRAFTS,
        headers=auth["rep"],
        json={
            **default_payload(company),
            "bank_account_id": account["id"],
            "currency": "EUR",
        },
    )
    assert bad_currency.status_code == 422
    selected = client.post(
        DRAFTS,
        headers=auth["rep"],
        json={
            **default_payload(company),
            "bank_account_id": account["id"],
            "line_items": [
                {"description": "Consulting service", "quantity": "2", "unit_price": "50"}
            ],
        },
    )
    assert selected.status_code == 201, selected.text
    assert NUMBER not in selected.text and "encrypted_number" not in selected.text
    assert selected.json()["bank_account"]["id"] == account["id"]
    draft_path = f"{DRAFTS}/{selected.json()['id']}"
    pdf_path = draft_path + "/quotation.pdf"
    assert client.get(pdf_path, headers=auth["rep"]).status_code == 409
    issue = client.post(draft_path + "/issue", headers=auth["rep"])
    assert issue.status_code == 200 and NUMBER not in issue.text

    replacement = "000000222222"
    assert (
        client.put(
            resource,
            headers=auth["lead"],
            json={
                **ACCOUNT,
                "account_number": replacement,
            },
        ).status_code
        == 200
    )
    assert client.get(pdf_path).status_code == 401
    assert client.get(pdf_path, headers=auth["other"]).status_code == 404
    pdf = client.get(pdf_path, headers=auth["rep"])
    assert pdf.status_code == 200 and pdf.headers["cache-control"] == "no-store"
    assert NUMBER.encode() in pdf.content and replacement.encode() not in pdf.content
    assert b"Consulting service" in pdf.content and b"USD 100.00" in pdf.content
    assert b"ABCD0123456" in pdf.content and b"ABCDINBB" in pdf.content
    assert (
        NUMBER.encode()
        not in client.get(
            draft_path + "/customer-notes.pdf",
            headers=auth["rep"],
        ).content
    )
    version = db_session.scalars(
        select(QuoteVersion).where(
            QuoteVersion.quote_id == UUID(selected.json()["id"]),
        )
    ).one()
    assert NUMBER not in str(version.snapshot)
    assert "encrypted_number" in version.snapshot["details"]["bank_account"]
    hidden = client.put(
        "/api/quote-settings/print", headers=auth["lead"], json={"show_bank_details": False}
    )
    assert hidden.status_code == 200
    assert NUMBER.encode() not in client.get(pdf_path, headers=auth["rep"]).content


def test_permissions_and_validation_do_not_expose_account_numbers(template_client):
    client, auth, _ = template_client
    assert client.get(PATH + "/options").status_code == 401
    assert client.get(PATH, headers=auth["rep"]).status_code == 403
    assert client.post(PATH, headers=auth["rep"], json=ACCOUNT).status_code == 403
    invalid = client.post(PATH, headers=auth["lead"], json={**ACCOUNT, "ifsc": "invalid"})
    assert invalid.status_code == 422 and NUMBER not in invalid.text
    invalid_number = "987654321!12"
    invalid = client.post(
        PATH, headers=auth["lead"], json={**ACCOUNT, "account_number": invalid_number}
    )
    assert invalid.status_code == 422 and invalid_number not in invalid.text


def test_account_number_cannot_be_stored_without_encryption(template_client, monkeypatch):
    client, auth, _ = template_client
    monkeypatch.setattr(
        quote_bank_accounts,
        "get_settings",
        lambda: get_settings().model_copy(
            update={"quote_bank_account_key": None},
        ),
    )
    result = client.post(PATH, headers=auth["lead"], json=ACCOUNT)
    assert result.status_code == 503 and NUMBER not in result.text
    assert client.get(PATH, headers=auth["lead"]).json() == []
