from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import select
from test_quote_templates import template_client as template_client

from app.models import QuoteSetting, QuoteVersion

PATH = "/api/quote-notes"
DRAFTS = "/api/quote-drafts"


def draft_values(company: str) -> dict:
    today = datetime.now(UTC).date()
    return {
        "title": "Quote notes test",
        "company_id": company,
        "kind": "mixed",
        "quote_date": today.isoformat(),
        "expiry_date": (today + timedelta(days=30)).isoformat(),
    }


def test_note_management_search_filters_and_default(template_client):
    client, auth, company = template_client
    private = client.post(
        PATH,
        headers=auth["lead"],
        json={
            "title": "Sales playbook",
            "content": "Minimum internal target 15%",
        },
    )
    assert private.status_code == 201, private.text
    note_id = private.json()["id"]
    assert private.json()["visibility"] == "internal"
    public = client.post(
        PATH,
        headers=auth["lead"],
        json={
            "title": "Delivery note",
            "content": "Tracking is provided",
            "visibility": "customer",
        },
    )
    assert public.status_code == 201, public.text
    public_id = public.json()["id"]

    found = client.get(
        PATH, headers=auth["lead"], params={"q": "TrAcKiNg", "visibility": "customer"}
    )
    assert [note["id"] for note in found.json()] == [public_id]
    assert client.get(PATH, headers=auth["lead"], params={"q": "%"}).json()[0]["id"] == note_id
    assert (
        client.get(PATH, headers=auth["lead"], params={"visibility": "internal"}).json()[0]["id"]
        == note_id
    )

    selected = client.put(f"{PATH}/{note_id}/default", headers=auth["lead"])
    assert selected.status_code == 200 and selected.json()["is_default"]
    edited = client.put(
        f"{PATH}/{note_id}",
        headers=auth["lead"],
        json={
            "title": "Sales playbook",
            "content": "Updated target 18%",
            "visibility": "internal",
        },
    )
    assert edited.status_code == 200 and edited.json()["is_default"]
    options = client.get(PATH + "/options", headers=auth["rep"])
    assert options.status_code == 200
    assert all("content" not in note for note in options.json())
    assert [note["id"] for note in options.json() if note["is_default"]] == [note_id]

    automatic = client.post(DRAFTS, headers=auth["rep"], json=draft_values(company))
    assert (
        automatic.status_code == 201
        and automatic.json()["notes"][0]["content"] == "Updated target 18%"
    )
    without_default = client.post(
        DRAFTS,
        headers=auth["rep"],
        json={
            **draft_values(company),
            "note_ids": [],
        },
    )
    assert without_default.status_code == 201 and without_default.json()["notes"] == []

    inactive = client.put(f"{PATH}/{note_id}/active", headers=auth["lead"], json={"active": False})
    assert (
        inactive.status_code == 200
        and not inactive.json()["active"]
        and not inactive.json()["is_default"]
    )
    assert client.put(f"{PATH}/{note_id}/default", headers=auth["lead"]).status_code == 409
    inactive_notes = client.get(PATH, headers=auth["lead"], params={"status": "inactive"})
    assert [note["id"] for note in inactive_notes.json()] == [note_id]
    assert [note["id"] for note in client.get(PATH + "/options", headers=auth["rep"]).json()] == [
        public_id
    ]
    rejected = client.post(
        DRAFTS,
        headers=auth["rep"],
        json={
            **draft_values(company),
            "note_ids": [note_id],
        },
    )
    assert rejected.status_code == 422
    restored = client.put(f"{PATH}/{note_id}/active", headers=auth["lead"], json={"active": True})
    assert restored.json()["active"] and not restored.json()["is_default"]


def test_only_customer_notes_enter_issued_pdf(template_client, db_session):
    client, auth, company = template_client
    private = client.post(
        PATH,
        headers=auth["lead"],
        json={
            "title": "Internal marker",
            "content": "PRIVATE DISCOUNT FLOOR",
            "visibility": "internal",
        },
    ).json()
    external = client.post(
        PATH,
        headers=auth["lead"],
        json={
            "title": "Public delivery",
            "content": "Customer can request tracking.",
            "visibility": "customer",
        },
    ).json()
    draft = client.post(
        DRAFTS,
        headers=auth["rep"],
        json={
            **draft_values(company),
            "note_ids": [private["id"], external["id"], external["id"]],
        },
    )
    assert draft.status_code == 201, draft.text
    assert [note["title"] for note in draft.json()["notes"]] == [
        "Internal marker",
        "Public delivery",
    ]
    draft_id = draft.json()["id"]
    pdf_path = f"{DRAFTS}/{draft_id}/customer-notes.pdf"
    assert client.get(pdf_path, headers=auth["rep"]).status_code == 409
    assert client.post(f"{DRAFTS}/{draft_id}/issue", headers=auth["rep"]).status_code == 200

    # Reclassifying the original saved note must not expose its issued snapshot.
    edited = client.put(
        f"{PATH}/{private['id']}",
        headers=auth["lead"],
        json={
            "title": "Reclassified",
            "content": "PRIVATE DISCOUNT FLOOR",
            "visibility": "customer",
        },
    )
    assert edited.status_code == 200
    assert client.get(pdf_path).status_code == 401
    assert client.get(pdf_path, headers=auth["other"]).status_code == 404
    pdf = client.get(pdf_path, headers=auth["rep"])
    assert pdf.status_code == 200, pdf.text
    assert pdf.headers["content-type"] == "application/pdf"
    assert pdf.content.startswith(b"%PDF-")
    assert b"Customer can request tracking." in pdf.content
    assert b"PRIVATE DISCOUNT FLOOR" not in pdf.content
    assert b"Internal marker" not in pdf.content
    assert b"Implementation service" not in pdf.content
    hidden = client.put(
        f"{PATH}/{external['id']}",
        headers=auth["lead"],
        json={
            "title": "Public delivery",
            "content": "Customer can request tracking.",
            "visibility": "internal",
        },
    )
    assert hidden.status_code == 200
    reissued_pdf = client.get(pdf_path, headers=auth["rep"])
    assert reissued_pdf.status_code == 200
    assert b"Customer can request tracking." not in reissued_pdf.content
    version = db_session.scalar(select(QuoteVersion).where(QuoteVersion.quote_id == UUID(draft_id)))
    assert version.snapshot["details"]["notes"][0]["visibility"] == "internal"


def test_permissions_and_legacy_notes(template_client, db_session):
    client, auth, _ = template_client
    legacy = QuoteSetting(
        feature="notes",
        key="example",
        data={
            "name": "Legacy note",
            "body": "A previous customer note",
            "visibility": "Customer",
        },
    )
    db_session.add(legacy)
    db_session.commit()
    assert client.get(PATH).status_code == 401
    assert client.get(PATH, headers=auth["rep"]).status_code == 403
    assert (
        client.post(PATH, headers=auth["rep"], json={"title": "New", "content": "Text"}).status_code
        == 403
    )
    assert client.put(f"{PATH}/{legacy.id}/default", headers=auth["rep"]).status_code == 403
    assert (
        client.put(
            f"{PATH}/{legacy.id}/active", headers=auth["rep"], json={"active": False}
        ).status_code
        == 403
    )
    assert (
        client.put(
            f"{PATH}/{legacy.id}", headers=auth["rep"], json={"title": "Edited", "content": "Text"}
        ).status_code
        == 403
    )
    response = client.get(PATH, headers=auth["lead"], params={"visibility": "customer"})
    assert response.status_code == 200
    assert response.json()[0]["title"] == "Legacy note"
    assert response.json()[0]["content"] == "A previous customer note"
