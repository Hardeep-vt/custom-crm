from datetime import UTC, datetime
from uuid import UUID, uuid4

import pytest
from sqlalchemy import func, select
from test_quote_bank_accounts import ACCOUNT, NUMBER
from test_quote_bank_accounts import bank_key as bank_key
from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.models import Company, Contact, Deal, Pipeline, PipelineStage, QuoteDraft, QuoteVersion
from app.routers import quote_drafts

PATH = "/api/quote-drafts"


def post_setting(client, headers, path, data):
    response = client.post(path, headers=headers, json=data)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def test_create_quote_saves_contact_deal_and_selected_settings(template_client, db_session):
    client, auth, company_id = template_client
    company = db_session.get(Company, UUID(company_id))
    contact = Contact(
        first_name="Asha", last_name="Rao", company_id=company.id, owner_id=company.owner_id
    )
    pipeline = Pipeline(name="Sales")
    db_session.add_all([contact, pipeline])
    db_session.flush()
    stage = PipelineStage(pipeline_id=pipeline.id, name="Open", sort_order=1)
    db_session.add(stage)
    db_session.flush()
    deal = Deal(
        name="Equipment rollout",
        company_id=company.id,
        owner_id=company.owner_id,
        pipeline_id=pipeline.id,
        stage_id=stage.id,
    )
    db_session.add(deal)
    db_session.commit()

    term = post_setting(
        client, auth["lead"], "/api/quote-terms", {"name": "Standard sale", "payment": "Net 30"}
    )
    note = post_setting(
        client,
        auth["lead"],
        "/api/quote-notes",
        {"title": "Delivery", "content": "Call before delivery.", "visibility": "customer"},
    )
    field = post_setting(
        client,
        auth["lead"],
        "/api/quote-extra-fields",
        {"label": "PO reference", "field_type": "text", "required": True},
    )
    item = post_setting(
        client,
        auth["lead"],
        "/api/quote-catalogue",
        {"name": "Projector", "kind": "product", "unit_price": "80.00"},
    )
    payload = {
        **default_payload(company_id),
        "title": "  Rollout quotation  ",
        "contact_id": str(contact.id),
        "deal_id": str(deal.id),
        "term_ids": [term],
        "note_ids": [note],
        "extra_field_values": {field: "PO-19"},
        "line_items": [
            {
                "catalogue_item_id": item,
                "description": "Projector",
                "quantity": "2",
                "unit_price": "80.00",
            },
            {"description": "Installation", "quantity": "1", "unit_price": "40.00"},
        ],
        "tax_rate": "5",
    }
    preview = client.post(
        PATH + "/pricing-preview",
        headers=auth["rep"],
        params={"kind": payload["kind"]},
        json={key: payload[key] for key in ("line_items", "tax_rate")},
    )
    assert preview.status_code == 200, preview.text
    assert preview.json()["total"] == "210.00"
    assert db_session.scalar(select(func.count()).select_from(QuoteDraft)) == 0
    response = client.post(PATH, headers=auth["rep"], json=payload)
    assert response.status_code == 201, response.text
    quote = response.json()
    assert quote["title"] == "Rollout quotation"
    assert quote["status"] == "draft" and quote["number"].startswith("QT-")
    assert quote["contact_name"] == "Asha Rao" and quote["deal_name"] == "Equipment rollout"
    assert quote["pricing"] == preview.json()
    assert quote["terms"][0]["id"] == term and quote["notes"][0]["id"] == note
    assert quote["extra_fields"][0]["value"] == "PO-19"
    stored = db_session.get(QuoteDraft, UUID(quote["id"]))
    assert stored.contact_id == contact.id and stored.deal_id == deal.id
    assert db_session.scalar(select(func.count()).select_from(QuoteVersion)) == 0
    assert client.get(f"{PATH}/{quote['id']}", headers=auth["rep"]).json() == quote
    assert client.get(PATH, headers=auth["rep"]).json()["items"][0]["id"] == quote["id"]


@pytest.mark.parametrize("include_bank_account", [True, False])
def test_create_product_draft_with_catalogue_and_reusable_terms(
    template_client, db_session, include_bank_account
):
    client, auth, company_id = template_client
    lead, rep = auth["lead"], auth["rep"]
    item = post_setting(
        client,
        lead,
        "/api/quote-catalogue",
        {"name": "CloudCRM Pro License", "kind": "product", "unit_price": "49.00"},
    )
    terms = post_setting(
        client,
        lead,
        "/api/quote-terms",
        {"name": "Standard Commercial Terms (Net 30)", "payment": "Net 30"},
    )
    template = post_setting(
        client, lead, "/api/quote-templates", {"name": "template 1", "kind": "product"}
    )
    account = post_setting(client, lead, "/api/quote-bank-accounts", ACCOUNT)
    payload = {
        **default_payload(company_id),
        "title": "Q1 2027 CloudCRM Rollout & Onboarding",
        "kind": "product",
        "quote_date": "2026-12-27",
        "expiry_date": "2027-01-26",
        "template_id": template,
        "currency": "USD",
        "term_ids": [terms],
        "agreement_version_id": None,
        "bank_account_id": account if include_bank_account else None,
        "line_items": [
            {
                "catalogue_item_id": item,
                "description": "CloudCRM Pro License",
                "quantity": "90",
                "unit_price": "49.00",
            }
        ],
        "tax_rate": "10",
    }
    preview = client.post(
        PATH + "/pricing-preview",
        headers=rep,
        params={"kind": "product"},
        json={key: payload[key] for key in ("line_items", "tax_rate", "currency")},
    )
    assert preview.status_code == 200, preview.text
    payload["pricing_revision"] = preview.headers["X-Quote-Pricing-Revision"]

    response = client.post(PATH, headers=rep, json=payload)
    assert response.status_code == 201, response.text
    draft = response.json()
    assert draft["status"] == "draft" and draft["template_name"] == "template 1"
    assert draft["terms"][0]["id"] == terms and draft["terms"][0]["payment"] == "Net 30"
    assert draft["agreement"] is None
    assert draft["pricing"] == preview.json()
    assert draft["pricing"]["subtotal"] == "4410.00"
    assert draft["pricing"]["tax_amount"] == "441.00"
    assert draft["total"] == "4851.00"
    assert NUMBER not in response.text and "encrypted_number" not in response.text
    if include_bank_account:
        assert draft["bank_account"]["id"] == account
        assert draft["bank_account"]["account_last_four"] == NUMBER[-4:]
    else:
        assert draft["bank_account"] is None
    stored = db_session.get(QuoteDraft, UUID(draft["id"]))
    assert (stored.details["bank_account"] is not None) == include_bank_account
    assert client.get(f"{PATH}/{draft['id']}", headers=rep).json() == draft


@pytest.mark.parametrize(
    ("field", "status"),
    [
        ("company_id", 422),
        ("contact_id", 422),
        ("deal_id", 404),
        ("template_id", 404),
        ("bank_account_id", 404),
        ("term_ids", 404),
        ("agreement_version_id", 404),
        ("line_items", 422),
    ],
)
def test_create_quote_rejects_missing_references(template_client, db_session, field, status):
    client, auth, company_id = template_client
    missing = str(uuid4())
    values = {
        "term_ids": [missing],
        "line_items": [
            {
                "catalogue_item_id": missing,
                "description": "Missing item",
                "quantity": "1",
                "unit_price": "49.00",
            }
        ],
    }
    response = client.post(
        PATH,
        headers=auth["rep"],
        json={**default_payload(company_id), field: values.get(field, missing)},
    )
    assert response.status_code == status, response.text
    assert response.json()["detail"]
    assert db_session.scalar(select(func.count()).select_from(QuoteDraft)) == 0


def test_failed_draft_response_rolls_back_draft_and_number(
    template_client, db_session, monkeypatch
):
    client, auth, company_id = template_client
    payload = default_payload(company_id)
    read_draft = quote_drafts.read_draft

    def fail_after_flush(db, draft, company, user):
        assert draft.id is not None and draft.number is not None
        raise RuntimeError("Draft response failed")

    monkeypatch.setattr(quote_drafts, "read_draft", fail_after_flush)
    with pytest.raises(RuntimeError, match="Draft response failed"):
        client.post(PATH, headers=auth["rep"], json=payload)
    assert db_session.scalar(select(func.count()).select_from(QuoteDraft)) == 0
    monkeypatch.setattr(quote_drafts, "read_draft", read_draft)
    retry = client.post(PATH, headers=auth["rep"], json=payload)
    assert retry.status_code == 201, retry.text
    assert retry.json()["number"].endswith("-000001")


@pytest.mark.parametrize("position", ["different_company", "archived", "unassigned", "missing"])
def test_create_quote_rejects_ineligible_contacts(template_client, db_session, position):
    client, auth, company_id = template_client
    company = db_session.get(Company, UUID(company_id))
    other_company = Company(name="Another Customer", owner_id=company.owner_id)
    db_session.add(other_company)
    db_session.flush()
    contact = Contact(
        first_name="Ravi",
        last_name="Shah",
        owner_id=company.owner_id,
        company_id={"different_company": other_company.id, "unassigned": None}.get(
            position, company.id
        ),
        archived_at=datetime.now(UTC) if position == "archived" else None,
    )
    db_session.add(contact)
    db_session.commit()
    payload = {
        **default_payload(company_id),
        "contact_id": str(uuid4() if position == "missing" else contact.id),
    }
    response = client.post(PATH, headers=auth["rep"], json=payload)
    assert response.status_code == 422
    expected = "selected company" if position in ("different_company", "unassigned") else "active"
    assert expected in response.json()["detail"]
    assert db_session.scalar(select(func.count()).select_from(QuoteDraft)) == 0
    legacy = client.post(PATH, headers=auth["rep"], json=default_payload(company_id))
    assert legacy.status_code == 201 and legacy.json()["contact_name"] is None
