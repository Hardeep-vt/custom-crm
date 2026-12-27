from datetime import UTC, datetime
from uuid import UUID

import pytest
from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.models import QuoteDraft

PATH = "/api/quote-drafts"


def create_quote(client, headers, company, title, **payload):
    response = client.post(
        PATH, headers=headers, json={**default_payload(company), "title": title, **payload}
    )
    assert response.status_code == 201, response.text
    return response.json()


def list_quotes(client, headers, **filters):
    response = client.get(PATH, headers=headers, params=filters)
    assert response.status_code == 200, response.text
    return response.json()


def test_quote_list_matches_detail_access_and_returns_only_summary_fields(template_client):
    client, auth, company = template_client
    assert client.get(PATH).status_code == 401
    assert list_quotes(client, auth["rep"]) == {"items": [], "total": 0, "offset": 0, "limit": 25}
    owned = create_quote(
        client,
        auth["rep"],
        company,
        "Owned quote",
        currency="EUR",
        line_items=[{"description": "Installation", "quantity": "2", "unit_price": "49.99"}],
    )
    other = create_quote(client, auth["other"], company, "Other rep quote")
    result = list_quotes(client, auth["rep"])
    assert result["total"] == 1
    assert result["items"] == [
        {
            "id": owned["id"],
            "number": owned["number"],
            "title": "Owned quote",
            "company_name": "Example Customer",
            "owner_name": "Rep",
            "status": "draft",
            "quote_date": owned["quote_date"],
            "expiry_date": owned["expiry_date"],
            "total": "99.98",
            "currency": "EUR",
        }
    ]
    assert list_quotes(client, auth["rep"], q=other["number"])["total"] == 0
    assert client.get(f"{PATH}/{other['id']}", headers=auth["rep"]).status_code == 404
    assert {quote["id"] for quote in list_quotes(client, auth["lead"])["items"]} == {
        owned["id"],
        other["id"],
    }


def test_quote_list_searches_and_filters_real_status_changes(template_client):
    client, auth, company = template_client
    draft = create_quote(client, auth["rep"], company, "100% setup")
    other = create_quote(client, auth["rep"], company, "Wholesale supplies")
    other_url = f"{PATH}/{other['id']}"
    for step, status in (
        ("issue", "issued"),
        ("mark-sent", "sent"),
        ("mark-responded", "responded"),
    ):
        response = client.post(f"{other_url}/{step}", headers=auth["rep"])
        assert response.status_code == 200, response.text
        listed = list_quotes(client, auth["rep"], status=status)
        assert listed["total"] == 1 and listed["items"][0]["id"] == other["id"]
        assert listed["items"][0]["status"] == status
    for q in ("  100% SEtup  ", "%", draft["number"].lower()):
        assert [item["id"] for item in list_quotes(client, auth["rep"], q=q)["items"]] == [
            draft["id"]
        ]
    assert list_quotes(client, auth["rep"], q="customer")["total"] == 2
    assert list_quotes(client, auth["rep"], q="customer", status="responded")["total"] == 1
    assert list_quotes(client, auth["rep"], q="WHolesale", status="draft")["total"] == 0


def test_quote_list_paginates_stably_and_includes_unnumbered_drafts(template_client, db_session):
    client, auth, company = template_client
    ids = [
        UUID(create_quote(client, auth["rep"], company, f"Quote {index}")["id"])
        for index in range(4)
    ]
    stamp = datetime.now(UTC)
    for identifier in ids:
        db_session.get(QuoteDraft, identifier).created_at = stamp
    db_session.get(QuoteDraft, ids[0]).number = None
    # Incomplete records cannot be opened in the existing quote details route.
    db_session.get(QuoteDraft, ids[1]).details = {}
    db_session.get(QuoteDraft, ids[2]).status = "issued"
    db_session.commit()

    first = list_quotes(client, auth["lead"], limit=1)
    second = list_quotes(client, auth["lead"], limit=1, offset=1)
    assert first["total"] == second["total"] == 2
    assert second["offset"] == second["limit"] == 1
    page_items = first["items"] + second["items"]
    assert [item["id"] for item in page_items] == [
        str(value) for value in sorted([ids[0], ids[3]], reverse=True)
    ]
    assert next(item for item in page_items if item["id"] == str(ids[0]))["number"] is None
    assert list_quotes(client, auth["lead"], offset=2)["items"] == []


@pytest.mark.parametrize(
    "params", [{"limit": 101}, {"offset": -1}, {"status": "unknown"}, {"q": "x" * 201}]
)
def test_quote_list_validates_query_parameters(template_client, params):
    client, auth, _ = template_client
    assert client.get(PATH, headers=auth["lead"], params=params).status_code == 422
