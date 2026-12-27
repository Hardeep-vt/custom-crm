from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.models import Company, Contact, Deal, Pipeline, PipelineStage, QuoteDraft
from app.routers import quote_drafts

PATH = "/api/quote-drafts"


def create_quote(client, auth, company, **overrides):
    response = client.post(
        PATH, headers=auth["rep"], json={**default_payload(company), **overrides}
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_quote_details_returns_saved_links_owner_and_exact_amounts(template_client, db_session):
    client, auth, company_id = template_client
    company = db_session.get(Company, UUID(company_id))
    contact = Contact(
        first_name="Asha", last_name="Rao", owner_id=company.owner_id, company_id=company.id
    )
    pipeline = Pipeline(name="Quote details sales")
    db_session.add_all([contact, pipeline])
    db_session.flush()
    stage = PipelineStage(pipeline_id=pipeline.id, name="Open", sort_order=0)
    db_session.add(stage)
    db_session.flush()
    deal = Deal(
        name="Education rollout",
        company_id=company.id,
        owner_id=company.owner_id,
        pipeline_id=pipeline.id,
        stage_id=stage.id,
    )
    db_session.add(deal)
    db_session.commit()

    created = create_quote(
        client,
        auth,
        company_id,
        contact_id=str(contact.id),
        deal_id=str(deal.id),
        currency="EUR",
        line_items=[{"description": "Workshop", "quantity": "2", "unit_price": "41.25"}],
    )
    url = f"{PATH}/{created['id']}"
    assert client.get(url).status_code == 401
    assert client.get(url, headers=auth["other"]).status_code == 404
    assert client.get(f"{PATH}/{uuid4()}", headers=auth["lead"]).status_code == 404
    for actor in ("rep", "lead"):
        response = client.get(url, headers=auth[actor])
        assert response.status_code == 200, response.text
        quote = response.json()
        assert quote["company_id"] == company_id and quote["company_name"] == company.name
        assert quote["owner_name"] == "Rep"
        assert quote["contact_id"] == str(contact.id) and quote["contact_name"] == "Asha Rao"
        assert quote["deal_id"] == str(deal.id) and quote["deal_name"] == "Education rollout"
        assert quote["currency"] == "EUR" and quote["total"] == "82.50"
        assert quote["pricing"]["line_items"][0]["description"] == "Workshop"
        assert quote["created_at"]
        assert quote["can_issue"] and not quote["can_mark_sent"]
        assert (
            quote["issued_at"] is None
            and quote["sent_at"] is None
            and quote["responded_at"] is None
        )


def test_quote_details_reads_workflow_activity_and_keeps_saved_pricing(template_client, db_session):
    client, auth, company_id = template_client
    created = create_quote(
        client,
        auth,
        company_id,
        line_items=[{"description": "Equipment", "quantity": "1", "unit_price": "45.00"}],
    )
    url = f"{PATH}/{created['id']}"
    response = client.post(url + "/issue", headers=auth["rep"])
    assert response.status_code == 200, response.text
    issued = response.json()
    assert issued["issued_at"] and issued["can_mark_sent"] and not issued["can_issue"]

    stored = db_session.get(QuoteDraft, UUID(created["id"]))
    stored.total = Decimal("300.00")
    stored.details = {**stored.details, "pricing": {**stored.details["pricing"], "total": "300.00"}}
    db_session.commit()
    sent = client.post(url + "/mark-sent", headers=auth["rep"]).json()
    assert sent["status"] == "sent" and sent["sent_at"] and not sent["can_mark_sent"]
    assert sent["responded_at"] is None
    responded = client.post(url + "/mark-responded", headers=auth["rep"]).json()
    assert responded["status"] == "responded" and responded["responded_at"]
    timeline = [
        datetime.fromisoformat(responded[key])
        for key in (
            "created_at",
            "issued_at",
            "sent_at",
            "responded_at",
        )
    ]
    assert timeline == sorted(timeline)
    assert responded["total"] == "45.00" and responded["pricing"] == issued["pricing"]
    assert client.get(url, headers=auth["rep"]).json() == responded
    assert client.get(url + "/quotation.pdf", headers=auth["rep"]).status_code == 200


def test_quote_details_uses_server_date_for_actions_and_keeps_legacy_totals(
    template_client, db_session, monkeypatch
):
    client, auth, company_id = template_client
    today = datetime.now(UTC).date()
    draft = create_quote(
        client, auth, company_id, quote_date=today.isoformat(), expiry_date=today.isoformat()
    )
    url = f"{PATH}/{draft['id']}"
    stored = db_session.get(QuoteDraft, UUID(draft["id"]))
    stored.details = {"kind": "service"}
    stored.total = Decimal("18.25")
    db_session.commit()
    legacy = client.get(url, headers=auth["rep"]).json()
    assert legacy["pricing"] is None and legacy["total"] == "18.25"
    assert legacy["can_issue"] and not legacy["is_expired"]
    issued = client.post(url + "/issue", headers=auth["rep"])
    assert issued.status_code == 200
    assert issued.json()["can_mark_sent"]

    class FutureClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime.combine(today + timedelta(days=1), datetime.min.time(), tzinfo=tz)

    monkeypatch.setattr(quote_drafts, "datetime", FutureClock)
    expired = client.get(url, headers=auth["rep"]).json()
    assert expired["status"] == "issued" and expired["is_expired"]
    assert not expired["can_mark_sent"] and expired["sent_at"] is None
    assert client.post(url + "/mark-sent", headers=auth["rep"]).status_code == 409
