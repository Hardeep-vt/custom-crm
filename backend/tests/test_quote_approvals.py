from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier
from uuid import UUID

import pytest
from sqlalchemy import select
from test_quote_series import db_session as db_session
from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.models import QuoteApproval, User
from app.routers import quote_approvals

QUOTES = "/api/quote-drafts"
POLICY = "/api/quote-settings/approvals"
QUEUE = "/api/quote-approvals/pending"


def create_quote(client, headers, company, **overrides):
    response = client.post(QUOTES, headers=headers, json={**default_payload(company), **overrides})
    assert response.status_code == 201, response.text
    return f"{QUOTES}/{response.json()['id']}"


def submit(client, headers, url, note=""):
    response = client.post(url + "/approvals", headers=headers, json={"note": note})
    assert response.status_code == 201, response.text
    return response.json()


def decide(client, headers, url, request, decision, note=""):
    return client.post(
        f"{url}/approvals/{request['id']}/decision",
        headers=headers,
        json={"decision": decision, "note": note},
    )


def test_approval_policy_defaults_to_off_and_only_leads_manage_it(template_client):
    client, auth, company = template_client
    assert client.get(POLICY, headers=auth["lead"]).json() == {"required": False}
    assert client.get(POLICY).status_code == 401
    assert client.get(POLICY, headers=auth["rep"]).status_code == 403
    assert client.put(POLICY, headers=auth["rep"], json={"required": True}).status_code == 403
    assert client.put(POLICY, headers=auth["lead"], json={"required": "true"}).status_code == 422
    old_url = create_quote(client, auth["rep"], company)
    assert client.post(old_url + "/issue", headers=auth["rep"]).status_code == 200
    assert client.put(POLICY, headers=auth["lead"], json={"required": True}).json() == {
        "required": True,
    }
    assert client.get(old_url, headers=auth["rep"]).json()["status"] == "issued"
    assert client.get(old_url + "/quotation.pdf", headers=auth["rep"]).status_code == 200
    url = create_quote(client, auth["rep"], company)
    details = client.get(url, headers=auth["rep"]).json()
    assert details["approval_required"] and not details["can_issue"]
    assert details["approval_status"] is None
    assert client.post(url + "/issue", headers=auth["rep"]).status_code == 409


def test_request_rejection_resubmission_and_approval(template_client, db_session):
    client, auth, company = template_client
    url = create_quote(client, auth["rep"], company, title="Equipment proposal")
    assert client.get(QUEUE, headers=auth["rep"]).status_code == 403
    assert client.get(url + "/approvals", headers=auth["other"]).status_code == 404
    assert client.post(url + "/approvals", headers=auth["other"], json={}).status_code == 404
    assert client.post(url + "/approvals", headers=auth["lead"], json={}).status_code == 403

    first = submit(client, auth["rep"], url, "  Check delivery terms.  ")
    assert first["attempt"] == 1 and first["request_note"] == "Check delivery terms."
    assert client.get(url, headers=auth["rep"]).json()["approval_status"] == "pending"
    queue = client.get(QUEUE, headers=auth["lead"]).json()
    assert queue["items"][0]["title"] == "Equipment proposal"
    assert queue["items"][0]["requester_name"] == "Rep" and not queue["has_more"]
    assert client.get(QUEUE, headers=auth["lead"], params={"offset": 1}).json()["items"] == []
    assert client.post(url + "/approvals", headers=auth["rep"], json={}).status_code == 409
    assert client.post(url + "/issue", headers=auth["rep"]).status_code == 409
    assert decide(client, auth["rep"], url, first, "approved").status_code == 403
    assert decide(client, auth["lead"], url, first, "rejected", " ").status_code == 422

    response = decide(client, auth["lead"], url, first, "rejected", "Clarify delivery timing.")
    assert response.status_code == 200, response.text
    assert response.json()["reviewer_name"] == "Lead" and response.json()["reviewed_at"]
    assert client.get(QUEUE, headers=auth["lead"]).json()["items"] == []
    assert client.post(url + "/issue", headers=auth["rep"]).status_code == 409
    history = client.get(url + "/approvals", headers=auth["rep"]).json()
    assert history["can_request"] and not history["can_review"]
    assert history["items"][0]["review_note"] == "Clarify delivery timing."

    second = submit(client, auth["rep"], url, "Delivery confirmed for Monday.")
    assert second["attempt"] == 2
    assert decide(client, auth["lead"], url, first, "approved").status_code == 409
    review = client.get(url + "/approvals", headers=auth["lead"]).json()
    assert review["can_review"] and not review["can_request"]
    assert decide(client, auth["lead"], url, second, "approved", "Confirmed").status_code == 200
    assert decide(client, auth["lead"], url, second, "rejected", "Too late").status_code == 409
    details = client.get(url, headers=auth["rep"]).json()
    assert details["status"] == "draft" and details["approval_status"] == "approved"
    assert details["can_issue"]
    assert client.post(url + "/issue", headers=auth["rep"]).status_code == 200
    assert client.post(url + "/approvals", headers=auth["rep"], json={}).status_code == 409
    history = client.get(url + "/approvals", headers=auth["rep"]).json()
    assert [item["status"] for item in history["items"]] == ["approved", "rejected"]
    rows = db_session.scalars(select(QuoteApproval).order_by(QuoteApproval.attempt)).all()
    assert rows[0].id == UUID(first["id"]) and rows[1].review_note == "Confirmed"


@pytest.mark.parametrize("required", [False, True])
def test_lead_can_issue_own_quote_without_creating_approval(template_client, db_session, required):
    client, auth, company = template_client
    lead = auth["lead"]
    assert client.put(POLICY, headers=lead, json={"required": required}).status_code == 200
    url = create_quote(client, lead, company)
    details = client.get(url, headers=lead).json()
    assert details["can_issue"] and not details["approval_required"]
    assert client.get(url + "/approvals", headers=lead).json() == {
        "items": [],
        "can_request": False,
        "can_review": False,
        "can_issue_without_approval": True,
    }
    assert client.post(url + "/approvals", headers=lead, json={}).status_code == 403
    assert client.get(QUEUE, headers=lead).json()["items"] == []
    assert client.post(url + "/issue", headers=lead).json()["status"] == "issued"
    assert db_session.scalars(select(QuoteApproval)).all() == []


def test_promotion_allows_direct_issue_and_preserves_previous_request(template_client, db_session):
    client, auth, company = template_client
    assert client.put(POLICY, headers=auth["lead"], json={"required": True}).status_code == 200
    url = create_quote(client, auth["rep"], company)
    request = submit(client, auth["rep"], url)
    rep = db_session.scalar(select(User).where(User.email == "rep@templates.test"))
    rep.role = "lead"
    db_session.commit()

    headers = auth["rep"]
    assert not client.get(url + "/approvals", headers=headers).json()["can_review"]
    assert decide(client, headers, url, request, "approved").status_code == 403
    assert client.post(url + "/approvals", headers=headers, json={}).status_code == 403
    assert client.post(url + "/issue", headers=headers).json()["status"] == "issued"
    assert client.get(QUEUE, headers=auth["lead"]).json()["items"] == []
    assert client.get(url + "/approvals", headers=headers).json()["items"] == [request]


def test_rep_request_stays_gated_if_policy_is_disabled(template_client):
    client, auth, company = template_client
    assert client.put(POLICY, headers=auth["lead"], json={"required": True}).status_code == 200
    url = create_quote(client, auth["rep"], company)
    request = submit(client, auth["rep"], url)
    assert client.put(POLICY, headers=auth["lead"], json={"required": False}).status_code == 200
    assert client.post(url + "/issue", headers=auth["rep"]).status_code == 409
    assert client.post(url + "/issue", headers=auth["lead"]).status_code == 409
    assert decide(client, auth["lead"], url, request, "approved").status_code == 200
    assert client.post(url + "/issue", headers=auth["rep"]).status_code == 200


def test_lead_still_needs_valid_issue_dates(template_client):
    client, auth, company = template_client
    yesterday = (datetime.now(UTC).date() - timedelta(days=1)).isoformat()
    url = create_quote(client, auth["lead"], company, quote_date=yesterday, expiry_date=yesterday)
    assert not client.get(url, headers=auth["lead"]).json()["can_issue"]
    assert client.post(url + "/issue", headers=auth["lead"]).status_code == 409


def test_expired_drafts_cannot_start_approval(template_client):
    client, auth, company = template_client
    yesterday = (datetime.now(UTC).date() - timedelta(days=1)).isoformat()
    url = create_quote(client, auth["rep"], company, quote_date=yesterday, expiry_date=yesterday)
    assert not client.get(url + "/approvals", headers=auth["rep"]).json()["can_request"]
    assert client.post(url + "/approvals", headers=auth["rep"], json={}).status_code == 409


def test_simultaneous_decisions_only_record_one_outcome(template_client, monkeypatch):
    client, auth, company = template_client
    url = create_quote(client, auth["rep"], company)
    request = submit(client, auth["rep"], url)
    barrier = Barrier(2, timeout=10)
    original = quote_approvals.find_quote

    def lock_together(*args, **kwargs):
        if kwargs.get("lock"):
            barrier.wait()
        return original(*args, **kwargs)

    monkeypatch.setattr(quote_approvals, "find_quote", lock_together)
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(
            pool.map(
                lambda decision: decide(client, auth["lead"], url, request, decision, "Reviewed"),
                ("approved", "rejected"),
            )
        )
    assert sorted(response.status_code for response in responses) == [200, 409]
    history = client.get(url + "/approvals", headers=auth["rep"]).json()["items"]
    assert len(history) == 1 and history[0]["status"] in {"approved", "rejected"}
