from uuid import UUID, uuid4

import pytest
from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.models import QuoteSetting

PATH = "/api/quote-catalogue"
DRAFTS = "/api/quote-drafts"
PREVIEW = DRAFTS + "/pricing-preview"
PRODUCT = {
    "name": "Desk lamp",
    "kind": "product",
    "sku": "desk-001",
    "unit": "each",
    "description": "Adjustable task lighting",
    "currency": "USD",
    "unit_price": "49.95",
}
SERVICE = {
    "name": "Installation",
    "kind": "service",
    "sku": "setup-001",
    "currency": "USD",
    "unit_price": "80.00",
    "unit": "hour",
}


def add_item(client, auth, payload):
    response = client.post(PATH, headers=auth["lead"], json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def quote_line(item, quantity="1", **overrides):
    return {
        "catalogue_item_id": item["id"],
        "description": item["name"],
        "unit_price": item["unit_price"],
        "quantity": quantity,
        **overrides,
    }


def test_catalogue_management_persistence_and_permissions(template_client, db_session):
    client, auth, _ = template_client
    assert client.get(PATH).status_code == 401
    assert client.post(PATH, headers=auth["rep"], json=PRODUCT).status_code == 403
    item = add_item(client, auth, PRODUCT)
    assert item == {**PRODUCT, "id": item["id"], "sku": "DESK-001", "active": True}
    assert db_session.get(QuoteSetting, UUID(item["id"])).data["unit_price"] == "49.95"
    item_path = f"{PATH}/{item['id']}"
    assert client.put(item_path, headers=auth["rep"], json=PRODUCT).status_code == 403
    assert (
        client.put(item_path + "/active", headers=auth["rep"], json={"active": False}).status_code
        == 403
    )

    edit = client.put(
        item_path,
        headers=auth["lead"],
        json={**PRODUCT, "sku": " DESK-002 ", "unit_price": "59.95"},
    )
    assert edit.status_code == 200 and edit.json()["id"] == item["id"]
    assert edit.json()["sku"] == "DESK-002"
    disabled = client.put(item_path + "/active", headers=auth["lead"], json={"active": False})
    assert disabled.status_code == 200 and disabled.json()["active"] is False
    assert client.get(PATH, headers=auth["rep"]).json() == {"items": [], "total": 0}
    assert client.get(PATH, headers=auth["rep"], params={"active": False}).json()["items"] == []
    assert client.get(PATH, headers=auth["lead"], params={"active": False}).json()["items"] == [
        disabled.json()
    ]
    edited_disabled = client.put(item_path, headers=auth["lead"], json=PRODUCT)
    assert edited_disabled.status_code == 200 and edited_disabled.json()["active"] is False
    assert client.put(item_path + "/active", headers=auth["lead"], json={"active": True}).json()[
        "active"
    ]
    assert client.get(PATH, headers=auth["rep"]).json()["items"][0]["id"] == item["id"]


def test_catalogue_search_filters_pagination_and_sku_uniqueness(template_client):
    client, auth, _ = template_client
    product = add_item(client, auth, PRODUCT)
    service = add_item(client, auth, {**SERVICE, "currency": "EUR"})
    other = add_item(client, auth, {**PRODUCT, "name": "Extension cord", "sku": ""})
    no_sku = add_item(client, auth, {**SERVICE, "name": "Repair", "sku": None})
    assert no_sku["sku"] is None and other["sku"] is None
    assert (
        client.post(PATH, headers=auth["lead"], json={**SERVICE, "sku": "DeSK-001"}).status_code
        == 409
    )
    assert (
        client.put(
            f"{PATH}/{service['id']}", headers=auth["lead"], json={**SERVICE, "sku": "desk-001"}
        ).status_code
        == 409
    )
    for params, expected in (
        ({"q": "desk-001"}, [product]),
        ({"q": "adjustable task", "kind": "product"}, [product, other]),
        ({"kind": "service", "currency": "EUR", "active": True}, [service]),
        ({"q": "%"}, []),
    ):
        result = client.get(PATH, headers=auth["rep"], params=params).json()
        assert result == {"items": expected, "total": len(expected)}
    page = client.get(PATH, headers=auth["rep"], params={"limit": 1, "offset": 1}).json()
    assert page == {"items": [other], "total": 4}


@pytest.mark.parametrize(
    "change",
    [
        {"kind": "mixed"},
        {"sku": "invalid code"},
        {"name": " "},
        {"unit_price": "-1"},
        {"unit_price": "12.345"},
        {"currency": "usd"},
    ],
)
def test_invalid_catalogue_values_are_rejected(template_client, change):
    client, auth, _ = template_client
    assert client.post(PATH, headers=auth["lead"], json={**PRODUCT, **change}).status_code == 422
    assert client.get(PATH, headers=auth["lead"]).json()["total"] == 0


def test_catalogue_lines_and_manual_items_use_existing_pricing_and_keep_a_snapshot(template_client):
    client, auth, company = template_client
    product = add_item(client, auth, PRODUCT)
    service = add_item(client, auth, SERVICE)
    pricing = {
        "line_items": [
            quote_line(product, "2"),
            quote_line(service, "0.5"),
            {"description": "Custom adapter", "quantity": "1", "unit_price": "10.00"},
        ],
        "tax_rate": "10",
    }
    preview = client.post(PREVIEW, headers=auth["rep"], params={"kind": "mixed"}, json=pricing)
    assert preview.status_code == 200, preview.text
    assert preview.json()["subtotal"] == "149.90"
    assert preview.json()["total"] == "164.89"
    assert set(preview.json()["line_items"][0]) == {
        "description",
        "quantity",
        "unit_price",
        "amount",
    }
    saved = client.post(DRAFTS, headers=auth["rep"], json={**default_payload(company), **pricing})
    assert saved.status_code == 201, saved.text
    path = f"{DRAFTS}/{saved.json()['id']}"
    item_path = f"{PATH}/{product['id']}"
    assert (
        client.put(
            item_path,
            headers=auth["lead"],
            json={**PRODUCT, "name": "New lamp", "unit_price": "69.95"},
        ).status_code
        == 200
    )
    assert (
        client.put(item_path + "/active", headers=auth["lead"], json={"active": False}).status_code
        == 200
    )
    assert client.get(path, headers=auth["rep"]).json()["pricing"] == preview.json()
    issued = client.post(path + "/issue", headers=auth["rep"])
    assert issued.status_code == 200 and issued.json()["pricing"] == preview.json()


def test_catalogue_lines_reject_unavailable_items_and_stale_values(template_client):
    client, auth, company = template_client
    item = add_item(client, auth, PRODUCT)
    settings = {"line_items": [quote_line(item)]}
    for data, params, code in (
        ({**settings, "currency": "EUR"}, {}, 422),
        (settings, {"kind": "service"}, 422),
        ({"line_items": [quote_line(item, catalogue_item_id=str(uuid4()))]}, {}, 422),
        ({"line_items": [quote_line(item, unit_price="0")]}, {}, 409),
        ({"line_items": [quote_line(item, description="Changed name")]}, {}, 409),
    ):
        response = client.post(PREVIEW, headers=auth["rep"], params=params, json=data)
        assert response.status_code == code, response.text
    mismatch = client.post(
        DRAFTS,
        headers=auth["rep"],
        json={**default_payload(company), **settings, "kind": "service"},
    )
    assert mismatch.status_code == 422
    item_path = f"{PATH}/{item['id']}"
    assert (
        client.put(
            item_path, headers=auth["lead"], json={**PRODUCT, "unit_price": "60.00"}
        ).status_code
        == 200
    )
    outdated = client.post(
        DRAFTS, headers=auth["rep"], json={**default_payload(company), **settings}
    )
    assert outdated.status_code == 409 and "select it again" in outdated.json()["detail"]
    assert (
        client.put(item_path + "/active", headers=auth["lead"], json={"active": False}).status_code
        == 200
    )
    assert client.post(PREVIEW, headers=auth["rep"], json=settings).status_code == 422
    assert client.get(DRAFTS, headers=auth["rep"]).json()["total"] == 0
