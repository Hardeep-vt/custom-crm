from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from threading import Barrier
from uuid import UUID

import pytest
from sqlalchemy import create_engine, event, select
from sqlalchemy.orm import Session
from test_quote_templates import template_client as template_client
from test_quote_terms import default_payload

from app.db import Base
from app.models import QuoteDraft, QuoteSeriesCounter, QuoteVersion
from app.routers import quote_drafts
from app.services import quote_series

SERIES = "/api/quote-settings/document-series"
DRAFTS = "/api/quote-drafts"
DEFAULT_FORMAT = "{prefix}-{year}-{number}"


@pytest.fixture
def db_session(tmp_path):
    # A file database gives simultaneous requests independent connections.
    engine = create_engine(f"sqlite+pysqlite:///{(tmp_path / 'series.db').as_posix()}")
    Base.metadata.create_all(engine)
    try:
        with Session(engine) as session:
            yield session
    finally:
        engine.dispose()


def create_quote(client, auth, company):
    response = client.post(DRAFTS, headers=auth["rep"], json=default_payload(company))
    assert response.status_code == 201, response.text
    return response.json()


def save_series(client, auth, **settings):
    response = client.put(SERIES, headers=auth["lead"], json=settings)
    assert response.status_code == 200, response.text
    return response.json()["next_quote_number"]


def test_series_permissions_and_preview_without_consuming_numbers(template_client):
    client, auth, company = template_client
    year = datetime.now(UTC).year
    assert client.get(SERIES).status_code == 401
    assert client.get(SERIES, headers=auth["rep"]).status_code == 403
    assert client.put(SERIES, headers=auth["rep"], json={"prefix": "OTHER"}).status_code == 403
    assert client.post(SERIES + "/preview", headers=auth["rep"], json={}).status_code == 403
    assert (
        client.get(SERIES, headers=auth["lead"]).json()["next_quote_number"] == f"QT-{year}-000001"
    )

    settings = {
        "prefix": "EST",
        "year_based": False,
        "number_format": "{number}/{prefix}",
        "starting_number": 19,
        "increment": 5,
        "padding": 4,
    }
    preview = client.post(SERIES + "/preview", headers=auth["lead"], json=settings)
    assert preview.status_code == 200
    assert preview.json()["next_quote_number"] == "0019/EST"
    assert client.get(SERIES, headers=auth["lead"]).json()["settings"]["prefix"] == "QT"
    assert save_series(client, auth, **settings) == "0019/EST"
    assert create_quote(client, auth, company)["number"] == "0019/EST"
    assert create_quote(client, auth, company)["number"] == "0024/EST"
    current = client.get(SERIES, headers=auth["lead"]).json()
    assert current == {"settings": settings, "next_quote_number": "0029/EST"}
    assert save_series(client, auth, **{**settings, "starting_number": 2}) == "0029/EST"
    assert save_series(client, auth, **{**settings, "starting_number": 50}) == "0050/EST"


@pytest.mark.parametrize(
    "settings",
    [
        {"prefix": "bad prefix"},
        {"starting_number": 0},
        {"increment": 0},
        {"padding": 13},
        {"year_based": False},
        {"number_format": "{prefix}-{number}"},
        {"number_format": "{prefix}-{year}-{number}-{number}"},
        {"number_format": "{prefix}-{year}-{number.__class__}"},
        {"number_format": "X" * 40 + DEFAULT_FORMAT},
    ],
)
def test_invalid_series_settings(template_client, settings):
    client, auth, _ = template_client
    assert client.put(SERIES, headers=auth["lead"], json=settings).status_code == 422
    assert client.post(SERIES + "/preview", headers=auth["lead"], json=settings).status_code == 422
    assert client.get(SERIES, headers=auth["lead"]).json()["settings"]["prefix"] == "QT"


def test_yearly_reset_and_continuous_sequences(template_client, monkeypatch):
    client, auth, company = template_client
    year = 2026

    class SeriesClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(year, 1, 1, tzinfo=tz)

    monkeypatch.setattr(quote_series, "datetime", SeriesClock)
    assert save_series(client, auth, starting_number=72) == "QT-2026-000072"
    assert create_quote(client, auth, company)["number"] == "QT-2026-000072"
    year = 2027
    assert create_quote(client, auth, company)["number"] == "QT-2027-000072"
    assert (
        save_series(client, auth, year_based=False, number_format="{prefix}-{number}")
        == "QT-000001"
    )
    assert create_quote(client, auth, company)["number"] == "QT-000001"
    year = 2028
    assert create_quote(client, auth, company)["number"] == "QT-000002"


def test_switching_series_preserves_existing_numbers_and_skips_collisions(template_client):
    client, auth, company = template_client
    year = datetime.now(UTC).year
    first = create_quote(client, auth, company)
    assert first["number"] == f"QT-{year}-000001"
    assert save_series(client, auth, prefix="Q", number_format="{prefix}T-{year}-{number}") == (
        f"QT-{year}-000002"
    )
    assert create_quote(client, auth, company)["number"] == f"QT-{year}-000002"
    assert save_series(client, auth) == f"QT-{year}-000003"

    path = f"{DRAFTS}/{first['id']}"
    issued = client.post(path + "/issue", headers=auth["rep"])
    assert issued.status_code == 200, issued.text
    assert issued.json()["number"] == first["number"]
    assert (
        client.get(SERIES, headers=auth["lead"]).json()["next_quote_number"] == f"QT-{year}-000003"
    )


def test_legacy_draft_gets_a_number_on_issue_and_uses_existing_counter(template_client, db_session):
    client, auth, company = template_client
    draft = create_quote(client, auth, company)
    identifier = UUID(draft["id"])
    year = datetime.now(UTC).year
    db_session.get(QuoteDraft, identifier).number = None
    db_session.get(QuoteSeriesCounter, ("QT", str(year))).next_number = 12
    db_session.commit()

    path = f"{DRAFTS}/{identifier}/issue"
    assert client.post(path, headers=auth["rep"]).json()["number"] == f"QT-{year}-000012"
    assert client.post(path, headers=auth["rep"]).json()["number"] == f"QT-{year}-000012"
    version = db_session.scalar(select(QuoteVersion).where(QuoteVersion.quote_id == identifier))
    assert version.snapshot["number"] == f"QT-{year}-000012"
    assert create_quote(client, auth, company)["number"] == f"QT-{year}-000013"


def test_failed_quote_insert_rolls_back_number_allocation(template_client):
    client, auth, company = template_client
    expected = save_series(client, auth, starting_number=100)

    class InsertFailure(Exception):
        pass

    def fail_insert(*_args):
        raise InsertFailure

    event.listen(QuoteDraft, "before_insert", fail_insert)
    try:
        with pytest.raises(InsertFailure):
            create_quote(client, auth, company)
    finally:
        event.remove(QuoteDraft, "before_insert", fail_insert)
    assert create_quote(client, auth, company)["number"] == expected


def test_exhausted_sequence_requires_a_new_series(template_client):
    client, auth, company = template_client
    expected = save_series(client, auth, starting_number=999_999_999)
    assert create_quote(client, auth, company)["number"] == expected
    assert client.get(SERIES, headers=auth["lead"]).json()["next_quote_number"] is None
    response = client.post(DRAFTS, headers=auth["rep"], json=default_payload(company))
    assert response.status_code == 409
    save_series(client, auth, prefix="NEW")
    assert create_quote(client, auth, company)["number"].startswith("NEW-")


def test_simultaneous_quote_creation_assigns_unique_numbers(
    template_client, db_session, monkeypatch
):
    client, auth, company = template_client
    workers = 8
    barrier = Barrier(workers, timeout=15)
    allocate = quote_series.allocate_quote_number

    def allocate_together(db):
        barrier.wait()
        return allocate(db)

    monkeypatch.setattr(quote_drafts, "allocate_quote_number", allocate_together)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        quotes = list(pool.map(lambda _: create_quote(client, auth, company), range(workers)))

    year = datetime.now(UTC).year
    numbers = {f"QT-{year}-{index:06d}" for index in range(1, workers + 1)}
    assert {quote["number"] for quote in quotes} == numbers
    assert set(db_session.scalars(select(QuoteDraft.number))) == numbers
    config = client.get(SERIES, headers=auth["lead"]).json()
    assert config["next_quote_number"] == f"QT-{year}-{workers + 1:06d}"
