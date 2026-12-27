from decimal import Decimal
from uuid import UUID

from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.models import QuoteDraft

PATH = "/api/quote-charges"
PREVIEW = "/api/quote-drafts/pricing-preview"


def create_charge(client, auth, name, kind, method, value, **options):
    response = client.post(
        PATH,
        headers=auth,
        json={
            "name": name,
            "kind": kind,
            "method": method,
            "value": value,
            **options,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_pricing_order_deduplication_and_persistence(template_client, db_session):
    client, auth, company = template_client
    percent_discount = create_charge(
        client, auth["lead"], "Seasonal", "discount", "percentage", "10"
    )
    fixed_discount = create_charge(client, auth["lead"], "Referral", "discount", "fixed", "5")
    shipping = create_charge(
        client, auth["lead"], "Shipping", "shipping", "fixed", "7.50", mandatory=True
    )
    handling = create_charge(
        client, auth["lead"], "Handling", "handling", "percentage", "10", mandatory=True
    )
    service = create_charge(client, auth["lead"], "Install", "service", "percentage", "5")
    unused = create_charge(client, auth["lead"], "Unused service", "service", "fixed", "25")
    pricing_request = {
        "currency": "USD",
        "line_items": [
            {"description": "Two products", "quantity": "2", "unit_price": "40.00"},
            {"description": "One service", "quantity": "1", "unit_price": "20.00"},
        ],
        "charge_ids": [
            percent_discount["id"],
            fixed_discount["id"],
            shipping["id"],
            shipping["id"],
            service["id"],
            service["id"],
        ],
        "tax_rate": "7.50",
    }
    preview = client.post(PREVIEW, headers=auth["rep"], json=pricing_request)
    assert preview.status_code == 200, preview.text
    prices = preview.json()
    assert prices["subtotal"] == "100.00"
    assert prices["discount_total"] == "15.00"
    assert prices["discounted_subtotal"] == "85.00"
    assert prices["fee_total"] == "20.25"
    assert prices["taxable_amount"] == "105.25"
    assert prices["tax_amount"] == "7.89"
    assert prices["total"] == "113.14"
    amounts = {charge["id"]: (charge["base"], charge["amount"]) for charge in prices["charges"]}
    assert amounts == {
        percent_discount["id"]: ("100.00", "-10.00"),
        fixed_discount["id"]: (None, "-5.00"),
        shipping["id"]: (None, "7.50"),
        handling["id"]: ("85.00", "8.50"),
        service["id"]: ("85.00", "4.25"),
    }
    assert unused["id"] not in amounts
    assert len(prices["charges"]) == 5

    draft = client.post(
        "/api/quote-drafts",
        headers=auth["rep"],
        json={**default_payload(company), **pricing_request},
    )
    assert draft.status_code == 201, draft.text
    assert draft.json()["pricing"] == prices
    stored = db_session.get(QuoteDraft, UUID(draft.json()["id"]))
    assert stored.subtotal == Decimal("100.00") and stored.total == Decimal("113.14")
    updated = client.put(
        f"{PATH}/{shipping['id']}",
        headers=auth["lead"],
        json={
            "name": "Shipping",
            "kind": "shipping",
            "method": "fixed",
            "value": "99",
            "mandatory": True,
        },
    )
    assert updated.status_code == 200
    issued = client.post(f"/api/quote-drafts/{stored.id}/issue", headers=auth["rep"])
    assert issued.status_code == 200, issued.text
    assert issued.json()["pricing"] == prices


def test_decimal_rounding_and_discounts_over_subtotal(template_client):
    client, auth, _ = template_client
    half = create_charge(client, auth["lead"], "Half", "discount", "percentage", "50")
    pricing_request = {
        "line_items": [
            {"description": "Fractional service", "unit_price": "0.01", "quantity": "0.5"}
        ],
        "charge_ids": [half["id"]],
    }
    result = client.post(PREVIEW, headers=auth["rep"], json=pricing_request)
    assert result.status_code == 200, result.text
    assert result.json()["line_items"][0]["amount"] == "0.01"
    assert result.json()["discount_total"] == "0.01"
    assert result.json()["total"] == "0.00"
    excessive = create_charge(client, auth["lead"], "Excess", "discount", "fixed", "1")
    denied = client.post(
        PREVIEW,
        headers=auth["rep"],
        json={
            **pricing_request,
            "charge_ids": [excessive["id"]],
        },
    )
    assert denied.status_code == 422 and "cannot exceed" in denied.json()["detail"]


def test_charge_permissions_currency_and_inactive_selection(template_client):
    client, auth, _ = template_client
    payload = {"name": "Shipping", "kind": "shipping", "method": "fixed", "value": "1"}
    assert client.get(PATH).status_code == 401
    assert client.post(PATH, headers=auth["rep"], json=payload).status_code == 403
    assert client.post(PREVIEW, json={}).status_code == 401
    assert (
        client.post(
            PATH,
            headers=auth["lead"],
            json={
                **payload,
                "method": "percentage",
                "value": "100.01",
            },
        ).status_code
        == 422
    )
    assert (
        client.post(PATH, headers=auth["lead"], json={**payload, "value": "0.009"}).status_code
        == 422
    )
    local = create_charge(
        client,
        auth["lead"],
        "Local service",
        "service",
        "fixed",
        "50",
        currency="INR",
        mandatory=True,
    )
    dollar = create_charge(client, auth["lead"], "US shipping", "shipping", "fixed", "5")
    assert (
        client.get(f"{PATH}/options?currency=USD", headers=auth["rep"]).json()[0]["id"]
        == dollar["id"]
    )
    rupees = client.post(PREVIEW, headers=auth["rep"], json={"currency": "INR"})
    assert rupees.json()["charges"][0]["id"] == local["id"]
    mismatched = client.post(PREVIEW, headers=auth["rep"], json={"charge_ids": [local["id"]]})
    assert mismatched.status_code == 422
    assert (
        client.put(
            f"{PATH}/{dollar['id']}/active",
            headers=auth["lead"],
            json={
                "active": False,
            },
        ).status_code
        == 200
    )
    assert client.get(f"{PATH}/options", headers=auth["rep"]).json() == []
    assert (
        client.post(PREVIEW, headers=auth["rep"], json={"charge_ids": [dollar["id"]]}).status_code
        == 422
    )
