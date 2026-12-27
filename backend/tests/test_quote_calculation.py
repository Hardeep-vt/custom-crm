from decimal import Decimal, localcontext
from uuid import uuid4

import pytest
from sqlalchemy import func, select
from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.config import get_settings
from app.models import QuoteDraft
from app.quote_charge_schemas import ChargeRecord, QuotePriceItem
from app.services.quote_calculation import QuoteCalculationError, price_quote

QUOTES = "/api/quote-drafts"
PREVIEW = QUOTES + "/pricing-preview"
CHARGES = "/api/quote-charges"
REVISION = "X-Quote-Pricing-Revision"


def line(quantity, unit_price):
    return QuotePriceItem(
        description="Line item", quantity=Decimal(quantity), unit_price=Decimal(unit_price)
    )


def test_calculation_rounds_individual_lines_and_tax_in_half_cent_cases():
    result = price_quote("USD", [line("0.5", "0.01"), line("1.5", "0.01")], [], Decimal("50"))

    assert [item.amount for item in result.line_items] == [Decimal("0.01"), Decimal("0.02")]
    assert result.subtotal == Decimal("0.03")
    assert result.tax_amount == Decimal("0.02")
    assert result.total == Decimal("0.05")


def test_calculation_keeps_decimal_precision_for_large_line_amounts():
    item = line("999999", "999999999")
    with localcontext() as context:
        context.prec = 6
        result = price_quote("USD", [item], [], Decimal("7.25"))
    assert result.subtotal == Decimal("999998999000001.00")
    assert result.tax_amount == Decimal("72499927427500.07")
    assert result.total == Decimal("1072498926427501.07")


def test_calculation_rejects_totals_beyond_database_limit():
    fees = [
        ChargeRecord(
            id=uuid4(),
            name=f"Fee {index}",
            kind="service",
            method="percentage",
            value=Decimal("100"),
            active=True,
        )
        for index in range(10)
    ]
    with pytest.raises(QuoteCalculationError, match="maximum quote amount"):
        price_quote("USD", [line("999999", "999999999")] * 100, fees, Decimal("100"))


def test_preview_revision_matches_equivalent_decimal_inputs(template_client):
    client, auth, company_id = template_client
    options = get_settings().cors_origins
    headers = {**auth["rep"], **({"Origin": options[0]} if options else {})}
    payload = {
        "line_items": [{"description": "Setup", "quantity": "1.0", "unit_price": "20.0"}],
        "tax_rate": "5",
    }
    preview = client.post(PREVIEW, headers=headers, json=payload)
    assert preview.status_code == 200, preview.text
    assert len(preview.headers[REVISION]) == 64
    if options:
        assert REVISION in preview.headers["access-control-expose-headers"]
    equivalent = {
        "line_items": [{"description": "Setup", "quantity": "1.000", "unit_price": "20.00"}],
        "tax_rate": "5.00",
    }
    second = client.post(PREVIEW, headers=auth["rep"], json=equivalent)
    assert second.headers[REVISION] == preview.headers[REVISION]
    created = client.post(
        QUOTES,
        headers=auth["rep"],
        json={
            **default_payload(company_id),
            **equivalent,
            "pricing_revision": preview.headers[REVISION],
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["pricing"]["total"] == "21.00"


def test_draft_save_rejects_stale_preview_and_persists_reviewed_totals(template_client, db_session):
    client, auth, company_id = template_client
    charge = {
        "name": "Delivery",
        "kind": "shipping",
        "method": "fixed",
        "value": "5.00",
        "mandatory": True,
    }
    created = client.post(CHARGES, headers=auth["lead"], json=charge)
    assert created.status_code == 201
    charge_path = f"{CHARGES}/{created.json()['id']}"
    pricing = {"line_items": [{"description": "Equipment", "quantity": "2", "unit_price": "50.00"}]}
    preview = client.post(PREVIEW, headers=auth["rep"], json=pricing)
    assert preview.json()["total"] == "105.00"
    quote = {**default_payload(company_id), **pricing}

    updated = client.put(charge_path, headers=auth["lead"], json={**charge, "value": "8.25"})
    assert updated.status_code == 200
    stale = client.post(
        QUOTES, headers=auth["rep"], json={**quote, "pricing_revision": preview.headers[REVISION]}
    )
    assert stale.status_code == 412
    assert db_session.scalar(select(func.count()).select_from(QuoteDraft)) == 0

    refreshed = client.post(PREVIEW, headers=auth["rep"], json=pricing)
    assert refreshed.json()["total"] == "108.25"
    confirmed = client.post(
        QUOTES, headers=auth["rep"], json={**quote, "pricing_revision": refreshed.headers[REVISION]}
    )
    assert confirmed.status_code == 201, confirmed.text
    created_draft = confirmed.json()
    assert created_draft["number"].endswith("-000001")
    assert created_draft["pricing"] == refreshed.json()
    assert db_session.scalar(select(QuoteDraft.total)) == Decimal("108.25")
    assert (
        client.put(charge_path, headers=auth["lead"], json={**charge, "value": "25"}).status_code
        == 200
    )
    issued = client.post(f"{QUOTES}/{created_draft['id']}/issue", headers=auth["rep"])
    assert issued.json()["pricing"] == refreshed.json()


def test_revision_changes_when_breakdown_changes_even_if_grand_total_is_equal(template_client):
    client, auth, company_id = template_client
    payload = {
        "line_items": [{"description": "Equipment", "quantity": "2", "unit_price": "50"}],
    }
    preview = client.post(PREVIEW, headers=auth["rep"], json=payload)
    changed = {
        "line_items": [{"description": "Equipment", "quantity": "1", "unit_price": "100"}],
    }
    assert (
        client.post(PREVIEW, headers=auth["rep"], json=changed).json()["total"]
        == preview.json()["total"]
    )
    rejected = client.post(
        QUOTES,
        headers=auth["rep"],
        json={
            **default_payload(company_id),
            **changed,
            "pricing_revision": preview.headers[REVISION],
        },
    )
    assert rejected.status_code == 412
