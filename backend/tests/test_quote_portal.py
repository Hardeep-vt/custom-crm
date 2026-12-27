from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from threading import Barrier
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select
from test_quote_series import db_session as db_session
from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.models import Company, QuoteDraft
from app.models.quote_draft import QuoteEvent, QuotePortalLink, QuoteVersion
from app.routers import quote_portal

STAFF = "/api/quote-portal/quotes"
CUSTOMER = "/api/customer-quotation"
DRAFTS = "/api/quote-drafts"


def create_quote(client, auth, company, *, issue=True, **payload):
    response = client.post(
        DRAFTS, headers=auth["rep"], json={**default_payload(company), **payload}
    )
    assert response.status_code == 201, response.text
    if issue:
        response = client.post(f"{DRAFTS}/{response.json()['id']}/issue", headers=auth["rep"])
        assert response.status_code == 200, response.text
    return response.json()


def links_path(quote):
    return f"{STAFF}/{quote['id']}/links"


def create_link(client, auth, quote, **payload):
    response = client.post(links_path(quote), headers=auth["rep"], json=payload)
    assert response.status_code == 201, response.text
    assert response.headers["cache-control"] == "no-store"
    return response.json()


def bearer(link):
    return {"Authorization": f"Bearer {link['token']}"}


def test_staff_scope_and_token_security(template_client, db_session):
    client, auth, company = template_client
    draft = create_quote(client, auth, company, issue=False)
    quote = create_quote(client, auth, company, title="Shareable quote")
    second = create_quote(client, auth, company, title="Another customer quote")
    assert client.get(STAFF).status_code == 401
    assert client.get(STAFF, headers=auth["other"]).json()["quotes"] == []
    assert {row["id"] for row in client.get(STAFF, headers=auth["lead"]).json()["quotes"]} == {
        quote["id"],
        second["id"],
    }
    assert client.post(links_path(draft), headers=auth["rep"], json={}).status_code == 409
    assert client.get(links_path(quote), headers=auth["other"]).status_code == 404
    assert client.post(links_path(quote), headers=auth["other"], json={}).status_code == 404
    assert client.post(links_path(quote), json={}).status_code == 401

    first_link = create_link(client, auth, quote)
    second_link = create_link(client, auth, second)
    row = db_session.get(QuotePortalLink, UUID(first_link["id"]))
    assert row.token_digest == sha256(first_link["token"].encode()).hexdigest()
    assert row.token_digest != first_link["token"]
    assert db_session.get(QuoteVersion, row.version_id).quote_id == UUID(quote["id"])
    management = client.get(links_path(quote), headers=auth["lead"]).json()
    assert list(management["links"][0]) == ["id", "expires_on", "created_at", "revoked", "viewed"]
    assert first_link["token"] not in str(management)
    bad_revoke = f"{links_path(quote)}/{second_link['id']}/revoke"
    assert client.post(bad_revoke, headers=auth["rep"]).status_code == 404
    other_revoke = f"{links_path(quote)}/{first_link['id']}/revoke"
    assert client.post(other_revoke, headers=auth["other"]).status_code == 404
    assert client.get(links_path(quote), headers=bearer(first_link)).status_code == 401

    path = CUSTOMER + "/view"
    missing = client.post(path)
    assert missing.status_code == 404 and missing.headers["cache-control"] == "no-store"
    assert client.post(path, headers=auth["lead"]).json() == missing.json()
    assert client.post(path, params={"token": first_link["token"]}).json() == missing.json()
    changed = first_link["token"][:-1] + ("A" if first_link["token"][-1] != "A" else "B")
    assert client.post(path, headers=bearer({"token": changed})).json() == missing.json()
    first_view = client.post(path, headers=bearer(first_link))
    second_view = client.post(path, headers=bearer(second_link))
    assert first_view.json()["number"] == quote["number"]
    assert second_view.json()["number"] == second["number"]
    assert first_view.headers["referrer-policy"] == "no-referrer"


def test_customer_details_and_pdf_use_issued_data_and_omit_internal_information(
    template_client, db_session
):
    client, auth, company = template_client

    def create_setting(path, payload):
        response = client.post(path, headers=auth["lead"], json=payload)
        assert response.status_code == 201, response.text
        return response.json()["id"]

    terms = create_setting("/api/quote-terms", {"name": "Delivery", "delivery": "Ships in 5 days"})
    private_note = create_setting(
        "/api/quote-notes",
        {
            "title": "Internal note",
            "content": "Confidential margin",
            "visibility": "internal",
        },
    )
    customer_note = create_setting(
        "/api/quote-notes",
        {
            "title": "Warranty",
            "content": "One year of coverage",
            "visibility": "customer",
        },
    )
    discount = create_setting(
        "/api/quote-charges",
        {
            "name": "Customer discount",
            "kind": "discount",
            "method": "fixed",
            "value": "5",
        },
    )
    extra_field = create_setting(
        "/api/quote-extra-fields", {"label": "Internal code", "field_type": "text"}
    )
    quote = create_quote(
        client,
        auth,
        company,
        title="Original quote title",
        term_ids=[terms],
        note_ids=[private_note, customer_note],
        charge_ids=[discount],
        extra_field_values={extra_field: "PRIVATE-REFERENCE"},
        line_items=[{"description": "Replacement filter", "quantity": "2", "unit_price": "25"}],
    )
    link = create_link(client, auth, quote)
    db_session.get(QuoteDraft, UUID(quote["id"])).title = "Updated internal title"
    db_session.get(Company, UUID(company)).name = "Updated internal company"
    db_session.commit()

    response = client.post(CUSTOMER + "/view", headers=bearer(link))
    assert response.status_code == 200, response.text
    view = response.json()
    assert set(view) == {
        "number",
        "title",
        "customer_name",
        "quote_date",
        "expiry_date",
        "pricing",
        "terms",
        "notes",
        "decision",
    }
    assert view["title"] == "Original quote title"
    assert view["customer_name"] == "Example Customer"
    assert view["terms"] == [{"title": "Delivery", "content": "Ships in 5 days"}]
    assert view["notes"] == [{"title": "Warranty", "content": "One year of coverage"}]
    assert view["pricing"]["total"] == "45.00"
    assert view["pricing"]["charges"] == [{"name": "Customer discount", "amount": "-5.00"}]
    assert view["pricing"]["line_items"][0]["description"] == "Replacement filter"
    for private in (
        quote["id"],
        company,
        discount,
        terms,
        customer_note,
        private_note,
        "PRIVATE-REFERENCE",
    ):
        assert private not in response.text
    pdf = client.get(CUSTOMER + "/quotation.pdf", headers=bearer(link))
    assert pdf.status_code == 200 and pdf.headers["cache-control"] == "no-store"
    assert pdf.headers["content-type"] == "application/pdf"
    for text in (
        b"Original quote title",
        b"Replacement filter",
        b"Ships in 5 days",
        b"One year of coverage",
    ):
        assert text in pdf.content
    for text in (b"Confidential margin", b"PRIVATE-REFERENCE", b"Updated internal title"):
        assert text not in pdf.content


def test_expiry_and_revocation_block_all_customer_operations(template_client, monkeypatch):
    client, auth, company = template_client
    quote = create_quote(client, auth, company)
    today = datetime.now(UTC).date()
    for expiry in (today - timedelta(days=1), today + timedelta(days=31)):
        response = client.post(
            links_path(quote), headers=auth["rep"], json={"expires_on": expiry.isoformat()}
        )
        assert response.status_code == 422
    expiring = create_link(client, auth, quote, expires_on=today.isoformat())
    revoked = create_link(client, auth, quote)
    valid = create_link(client, auth, quote)
    assert client.post(CUSTOMER + "/view", headers=bearer(expiring)).status_code == 200
    revocation = f"{links_path(quote)}/{revoked['id']}/revoke"
    assert client.post(revocation, headers=auth["lead"]).json()["revoked"]
    monkeypatch.setattr(quote_portal, "utc_today", lambda: today + timedelta(days=1))

    for link in (expiring, revoked):
        assert client.post(CUSTOMER + "/view", headers=bearer(link)).status_code == 404
        assert client.get(CUSTOMER + "/quotation.pdf", headers=bearer(link)).status_code == 404
        assert (
            client.post(
                CUSTOMER + "/decision", headers=bearer(link), json={"decision": "accepted"}
            ).status_code
            == 404
        )
        assert (
            client.post(
                CUSTOMER + "/comments", headers=bearer(link), json={"comment": "Blocked"}
            ).status_code
            == 404
        )
    assert client.post(CUSTOMER + "/view", headers=bearer(valid)).status_code == 200
    monkeypatch.setattr(quote_portal, "utc_today", lambda: today + timedelta(days=31))
    assert client.post(CUSTOMER + "/view", headers=bearer(valid)).status_code == 404
    assert client.post(links_path(quote), headers=auth["rep"], json={}).status_code == 409


@pytest.mark.parametrize("decision", ["accepted", "rejected"])
def test_customer_responses_create_an_audit_trail(template_client, db_session, decision):
    client, auth, company = template_client
    quote = create_quote(client, auth, company)
    link = create_link(client, auth, quote)
    alternate = create_link(client, auth, quote)
    other_decision = "rejected" if decision == "accepted" else "accepted"
    for _ in range(2):
        assert client.post(CUSTOMER + "/view", headers=bearer(link)).json()["decision"] is None
    assert client.get(CUSTOMER + "/quotation.pdf", headers=bearer(link)).status_code == 200
    for comment in (" ", "X" * 2001, "hidden\x00character"):
        assert (
            client.post(
                CUSTOMER + "/comments", headers=bearer(link), json={"comment": comment}
            ).status_code
            == 422
        )
    assert (
        client.post(
            CUSTOMER + "/decision",
            headers=bearer(link),
            json={"decision": decision, "quote_id": str(uuid4()), "total": "0.01"},
        ).status_code
        == 422
    )
    comment = client.post(
        CUSTOMER + "/comments",
        headers=bearer(link),
        json={"comment": "  Please confirm delivery.  "},
    )
    assert comment.status_code == 204 and comment.content == b""
    for token in (link, alternate):
        response = client.post(
            CUSTOMER + "/decision", headers=bearer(token), json={"decision": decision}
        )
        assert response.status_code == 200 and response.json() == {"decision": decision}
    assert (
        client.post(
            CUSTOMER + "/decision", headers=bearer(alternate), json={"decision": other_decision}
        ).status_code
        == 409
    )
    assert client.post(CUSTOMER + "/view", headers=bearer(link)).json()["decision"] == decision
    staff_quote = client.get(f"{DRAFTS}/{quote['id']}", headers=auth["rep"]).json()
    assert staff_quote["status"] == "responded"
    assert staff_quote["pricing"] == quote["pricing"]
    management = client.get(links_path(quote), headers=auth["rep"]).json()
    assert management["decision"] == decision
    assert sorted(event["kind"] for event in management["events"]) == sorted(
        [
            "viewed",
            "downloaded",
            "commented",
            decision,
        ]
    )
    assert all(event["portal_link_id"] == link["id"] for event in management["events"])
    assert (
        next(e for e in management["events"] if e["kind"] == "commented")["detail"]
        == "Please confirm delivery."
    )
    assert all(row.actor_id is None for row in db_session.scalars(select(QuoteEvent)))


def test_simultaneous_opposite_responses_record_only_one_decision(template_client, monkeypatch):
    client, auth, company = template_client
    quote = create_quote(client, auth, company)
    links = [create_link(client, auth, quote), create_link(client, auth, quote)]
    barrier = Barrier(2, timeout=10)
    original_lock = quote_portal.lock_quote

    def concurrent_lock(*args):
        barrier.wait()
        return original_lock(*args)

    monkeypatch.setattr(quote_portal, "lock_quote", concurrent_lock)

    def decide(args):
        link, decision = args
        return client.post(
            CUSTOMER + "/decision", headers=bearer(link), json={"decision": decision}
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(decide, zip(links, ("accepted", "rejected"), strict=True)))
    assert sorted(response.status_code for response in responses) == [200, 409]
    management = client.get(links_path(quote), headers=auth["rep"]).json()
    assert len(management["events"]) == 1
    assert management["events"][0]["kind"] == management["decision"]
