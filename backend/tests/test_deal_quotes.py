from copy import deepcopy
from uuid import UUID

from sqlalchemy import select
from test_quote_portal import CUSTOMER, bearer, create_link
from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.models import Company, Deal, Pipeline, PipelineStage, QuoteDraft, QuoteVersion


def setup_deals(db, company_id):
    company = db.get(Company, UUID(company_id))
    pipeline = Pipeline(name="Negotiations")
    db.add(pipeline)
    db.flush()
    stage = PipelineStage(pipeline_id=pipeline.id, name="Open", sort_order=1)
    db.add(stage)
    db.flush()
    deals = [
        Deal(
            name=name,
            company_id=company.id,
            owner_id=company.owner_id,
            pipeline_id=pipeline.id,
            stage_id=stage.id,
        )
        for name in ("Software rollout", "Unrelated deal")
    ]
    db.add_all(deals)
    db.commit()
    return [str(deal.id) for deal in deals]


def create_quote(client, headers, company, deal_id, title):
    result = client.post(
        "/api/quote-drafts",
        headers=headers,
        json={
            **default_payload(company),
            "deal_id": deal_id,
            "title": title,
            "currency": "EUR",
            "line_items": [{"description": "License", "quantity": "2", "unit_price": "49.00"}],
        },
    )
    assert result.status_code == 201, result.text
    return result.json()


def issue(client, headers, quote):
    response = client.post(f"/api/quote-drafts/{quote['id']}/issue", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_deal_quotes_respect_deal_company_and_quote_permissions(template_client, db_session):
    client, auth, company = template_client
    deal, unrelated = setup_deals(db_session, company)
    path = f"/api/deals/{deal}"
    assert client.get(path).status_code == 401
    assert client.get(path, headers=auth["rep"]).json()["quotes"] == []

    pending = create_quote(client, auth["rep"], company, deal, "Waiting for approval")
    assert (
        client.post(
            f"/api/quote-drafts/{pending['id']}/approvals", headers=auth["rep"], json={}
        ).status_code
        == 201
    )
    draft = create_quote(client, auth["rep"], company, deal, "Alternate offer")
    private = create_quote(client, auth["other"], company, deal, "Another owner's quote")
    create_quote(client, auth["rep"], company, unrelated, "Different deal")
    create_quote(client, auth["rep"], company, None, "Unlinked quote")

    original_company = db_session.get(Company, UUID(company))
    foreign = Company(name="Other company", owner_id=original_company.owner_id)
    db_session.add(foreign)
    db_session.commit()
    foreign_quote = create_quote(client, auth["rep"], str(foreign.id), None, "Company mismatch")
    db_session.get(QuoteDraft, UUID(foreign_quote["id"])).deal_id = UUID(deal)
    db_session.commit()

    result = client.get(path, headers=auth["rep"])
    assert result.status_code == 200, result.text
    quotes = result.json()["quotes"]
    assert [item["id"] for item in quotes] == [draft["id"], pending["id"]]
    assert [item["status"] for item in quotes] == ["draft", "awaiting_approval"]
    assert quotes[0] == {
        "id": draft["id"],
        "title": draft["title"],
        "number": draft["number"],
        "revision": None,
        "status": "draft",
        "total": "98.00",
        "currency": "EUR",
        "created_at": draft["created_at"],
    }
    assert {item["id"] for item in client.get(path, headers=auth["lead"]).json()["quotes"]} == {
        draft["id"],
        pending["id"],
        private["id"],
    }
    assert [item["id"] for item in client.get(path, headers=auth["other"]).json()["quotes"]] == [
        private["id"]
    ]


def test_deal_quotes_show_snapshots_customer_outcomes_and_revocation(template_client, db_session):
    client, auth, company = template_client
    deal, _ = setup_deals(db_session, company)
    rep = auth["rep"]
    accepted = issue(client, rep, create_quote(client, rep, company, deal, "Original offer"))
    accepted_link = create_link(client, auth, accepted)
    decision = client.post(
        CUSTOMER + "/decision", headers=bearer(accepted_link), json={"decision": "accepted"}
    )
    assert decision.status_code == 200, decision.text

    revoked = issue(client, rep, create_quote(client, rep, company, deal, "Withdrawn link"))
    link = create_link(client, auth, revoked)
    link_path = f"/api/quote-portal/quotes/{revoked['id']}/links/{link['id']}/revoke"
    assert client.post(link_path, headers=rep).status_code == 200

    original = db_session.scalar(
        select(QuoteVersion).where(QuoteVersion.quote_id == UUID(accepted["id"]))
    )
    revised = deepcopy(original.snapshot)
    revised["title"] = "Revised offer"
    revised["details"]["pricing"]["total"] = "164.00"
    db_session.add(QuoteVersion(quote_id=original.quote_id, revision=2, snapshot=revised))
    db_session.get(QuoteDraft, original.quote_id).status = "issued"
    db_session.commit()

    path = f"/api/deals/{deal}"
    result = client.get(path, headers=rep)
    assert result.status_code == 200, result.text
    quotes = result.json()["quotes"]
    assert [
        (item["title"], item["revision"], item["status"], item["total"]) for item in quotes
    ] == [
        ("Revised offer", 2, "issued", "164.00"),
        ("Withdrawn link", 1, "revoked", "98.00"),
        ("Original offer", 1, "accepted", "98.00"),
    ]
    assert accepted_link["token"] not in result.text and link["token"] not in result.text
    version_path = f"/api/quote-drafts/{accepted['id']}/versions"
    version = client.get(version_path + "/2", headers=rep).json()
    assert version["title"] == "Revised offer" and version["total"] == "164.00"
    assert not version["can_issue"] and not version["can_mark_sent"]
    assert client.get(version_path + "/1", headers=rep).json()["title"] == "Original offer"
    assert client.get(version_path + "/3", headers=rep).status_code == 404
    assert client.get(version_path + "/2", headers=auth["other"]).status_code == 404

    create_link(client, auth, revoked)
    quotes = client.get(path, headers=rep).json()["quotes"]
    assert next(item for item in quotes if item["id"] == revoked["id"])["status"] == "issued"
