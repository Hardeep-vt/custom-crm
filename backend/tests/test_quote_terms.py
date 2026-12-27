from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import select
from test_quote_templates import template_client as template_client

from app.models import Company, Deal, Pipeline, PipelineStage, QuoteVersion, User

PATH = "/api/quote-terms"
DRAFTS = "/api/quote-drafts"


def default_payload(company_id: str) -> dict:
    today = datetime.now(UTC).date()
    return {
        "company_id": company_id,
        "title": "Example quote",
        "kind": "mixed",
        "quote_date": today.isoformat(),
        "expiry_date": (today + timedelta(days=30)).isoformat(),
    }


def test_terms_create_edit_default_and_multiple_selection(template_client):
    client, auth, company = template_client
    payload = {
        "name": "Standard sale",
        "payment": "Net 30",
        "delivery": "Delivery in 10 days",
        "cancellation": "Cancel before dispatch",
        "warranty": "One year",
        "validity": "Valid for 30 days",
    }
    created = client.post(PATH, headers=auth["lead"], json=payload)
    assert created.status_code == 201, created.text
    standard = created.json()
    uri = f"{PATH}/sets/{standard['id']}"
    first_default = client.put(uri + "/default", headers=auth["lead"])
    assert first_default.status_code == 200 and first_default.json()["is_default"]
    updated = client.put(uri, headers=auth["lead"], json={**payload, "payment": "Net 45"})
    assert updated.json()["payment"] == "Net 45" and updated.json()["is_default"]
    extra = client.post(
        PATH,
        headers=auth["lead"],
        json={
            "name": "Extended warranty",
            "warranty": "Two years",
        },
    ).json()
    draft = default_payload(company)
    options = client.get(
        f"{PATH}/options",
        headers=auth["rep"],
        params={
            "company_id": company,
            "quote_date": draft["quote_date"],
        },
    )
    assert options.status_code == 200, options.text
    assert {entry["id"] for entry in options.json()["terms"] if entry["is_default"]} == {
        standard["id"],
    }
    automatic = client.post(DRAFTS, headers=auth["rep"], json=draft)
    assert automatic.status_code == 201 and automatic.json()["terms"][0]["id"] == standard["id"]
    combined = client.post(
        DRAFTS,
        headers=auth["rep"],
        json={
            **draft,
            "term_ids": [standard["id"], extra["id"], extra["id"]],
        },
    )
    assert combined.status_code == 201, combined.text
    assert [term["id"] for term in combined.json()["terms"]] == [standard["id"], extra["id"]]
    explicit_none = client.post(DRAFTS, headers=auth["rep"], json={**draft, "term_ids": []})
    assert explicit_none.status_code == 201 and explicit_none.json()["terms"] == []
    deactivated = client.put(uri + "/active", headers=auth["lead"], json={"active": False})
    assert deactivated.status_code == 200 and not deactivated.json()["is_default"]
    assert client.put(uri + "/default", headers=auth["lead"]).status_code == 409
    rejected = client.post(
        DRAFTS,
        headers=auth["rep"],
        json={
            **draft,
            "term_ids": [standard["id"]],
        },
    )
    assert rejected.status_code == 422
    reread = client.get(f"{DRAFTS}/{combined.json()['id']}", headers=auth["rep"])
    assert reread.json()["terms"][0]["payment"] == "Net 45"


def test_company_agreement_reused_and_issued_version_preserved(template_client, db_session):
    client, auth, company = template_client
    owner = db_session.scalar(select(User).where(User.role == "rep").order_by(User.email))
    other_company = Company(name="Different Company", owner_id=owner.id)
    pipeline = Pipeline(name="Terms pipeline")
    db_session.add_all([other_company, pipeline])
    db_session.flush()
    stage = PipelineStage(pipeline_id=pipeline.id, name="Open", sort_order=1)
    db_session.add(stage)
    db_session.flush()
    deals = [
        Deal(
            name=name,
            company_id=company_id,
            owner_id=owner.id,
            pipeline_id=pipeline.id,
            stage_id=stage.id,
        )
        for name, company_id in (
            ("First deal", UUID(company)),
            ("Second deal", UUID(company)),
            ("Different company deal", other_company.id),
        )
    ]
    db_session.add_all(deals)
    db_session.commit()

    draft = default_payload(company)
    agreement = {
        "name": "Example customer MSA",
        "effective_date": draft["quote_date"],
        "text": "Original signed terms.",
    }
    first = client.post(
        PATH + "/agreements", headers=auth["lead"], params={"company_id": company}, json=agreement
    )
    assert first.status_code == 201, first.text
    v1 = first.json()
    assert v1["version"] == 1
    reusable = client.post(
        PATH, headers=auth["lead"], json={"name": "Payment conditions", "payment": "Net 30"}
    ).json()
    for deal in deals[:2]:
        saved = client.post(
            DRAFTS,
            headers=auth["rep"],
            json={
                **draft,
                "deal_id": str(deal.id),
                "agreement_version_id": v1["id"],
                "term_ids": [reusable["id"]],
            },
        )
        assert saved.status_code == 201, saved.text
        assert saved.json()["agreement"]["id"] == v1["id"]
        assert saved.json()["deal_name"] == deal.name
    uri = f"{DRAFTS}/{saved.json()['id']}"
    assert client.post(uri + "/issue", headers=auth["other"]).status_code == 404
    issued = client.post(uri + "/issue", headers=auth["rep"])
    assert issued.status_code == 200, issued.text
    assert issued.json()["status"] == "issued" and issued.json()["number"].startswith("QT-")
    assert (
        client.post(uri + "/issue", headers=auth["rep"]).json()["number"] == issued.json()["number"]
    )
    edited_terms = client.put(
        f"{PATH}/sets/{reusable['id']}",
        headers=auth["lead"],
        json={"name": "Payment conditions", "payment": "Net 60"},
    )
    assert edited_terms.status_code == 200
    second = client.post(
        f"{PATH}/agreements/{v1['agreement_id']}/versions",
        headers=auth["lead"],
        json={**agreement, "text": "Replacement signed terms."},
    )
    assert second.status_code == 201, second.text
    v2 = second.json()
    assert v2["version"] == 2 and v2["id"] != v1["id"]
    disabled = client.put(
        f"{PATH}/agreements/{v1['id']}/active", headers=auth["lead"], json={"active": False}
    )
    assert disabled.status_code == 200

    options = client.get(
        f"{PATH}/options",
        params={
            "company_id": company,
            "quote_date": draft["quote_date"],
        },
        headers=auth["rep"],
    )
    assert [item["id"] for item in options.json()["agreements"]] == [v2["id"]]
    reread = client.get(uri, headers=auth["rep"])
    assert reread.status_code == 200 and reread.json()["agreement"]["id"] == v1["id"]
    assert reread.json()["terms"][0]["payment"] == "Net 30"
    versions = db_session.scalars(
        select(QuoteVersion).where(
            QuoteVersion.quote_id == UUID(issued.json()["id"]),
        )
    ).all()
    assert len(versions) == 1
    snapshot = versions[0].snapshot["details"]["agreement"]
    assert snapshot["text"] == agreement["text"]
    assert snapshot["version"] == 1
    history = client.get(
        PATH + "/agreements", headers=auth["lead"], params={"company_id": company}
    ).json()
    assert {record["text"] for record in history} == {
        "Original signed terms.",
        "Replacement signed terms.",
    }
    wrong_company = client.post(
        DRAFTS,
        headers=auth["rep"],
        json={
            **draft,
            "company_id": str(other_company.id),
            "agreement_version_id": v2["id"],
        },
    )
    assert wrong_company.status_code == 422
    wrong_deal = client.post(
        DRAFTS,
        headers=auth["rep"],
        json={
            **draft,
            "deal_id": str(deals[2].id),
            "agreement_version_id": v2["id"],
        },
    )
    assert wrong_deal.status_code == 422


def test_only_leads_manage_terms_and_agreements(template_client):
    client, auth, company = template_client
    assert client.get(PATH).status_code == 401
    assert client.get(PATH, headers=auth["rep"]).status_code == 403
    assert (
        client.post(
            PATH, headers=auth["rep"], json={"name": "Example", "payment": "Net 30"}
        ).status_code
        == 403
    )
    assert (
        client.get(
            PATH + "/agreements", headers=auth["rep"], params={"company_id": company}
        ).status_code
        == 403
    )
    assert (
        client.post(
            PATH + "/agreements", headers=auth["rep"], params={"company_id": company}, json={}
        ).status_code
        == 403
    )
