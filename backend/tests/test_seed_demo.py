from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

import app.seed_demo as demo
from app.models import Company, Contact, Task, User
from app.seed import DEVELOPMENT_USERS


def test_demo_seed_creates_linked_records_once(db_session: Session, monkeypatch) -> None:
    for name, email, _password, role, team in DEVELOPMENT_USERS:
        db_session.add(User(name=name, email=email, password_hash="unused", role=role, team=team))
    db_session.commit()
    monkeypatch.setattr(demo, "seed_users", lambda **_kwargs: None)
    monkeypatch.setattr(demo, "SessionLocal", sessionmaker(bind=db_session.bind))
    now = datetime(2026, 12, 18, tzinfo=UTC)

    first = demo.seed_demo(now=now)
    second = demo.seed_demo(now=now)

    assert first["companies"] == 20
    assert first["contacts"] == 40
    assert first["tasks"] == 60
    assert all(value == 0 for value in second.values())
    assert db_session.scalar(select(func.count()).select_from(Company)) == 20
    assert db_session.scalar(select(func.count()).select_from(Contact)) == 40
    assert db_session.scalar(select(func.count()).select_from(Task)) == 60
    assert all(
        task.created_at >= now - timedelta(days=730) and task.created_at <= now
        for task in db_session.scalars(select(Task))
    )
