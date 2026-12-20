from datetime import UTC
from decimal import Decimal
from uuid import UUID

import pytest
from sqlalchemy import String
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models import Deal, Pipeline, PipelineStage, UUIDTimestampMixin
from app.models.company import Company
from app.models.contact import Contact
from app.models.user import User


class TimestampProbe(UUIDTimestampMixin, Base):
    __tablename__ = "timestamp_probe"

    label: Mapped[str] = mapped_column(String(40), nullable=False)


def test_shared_model_fields_use_uuid_and_utc(db_session) -> None:
    record = TimestampProbe(label="test")
    db_session.add(record)
    db_session.commit()
    db_session.refresh(record)

    assert isinstance(record.id, UUID)
    assert record.created_at.utcoffset().total_seconds() == 0
    assert record.updated_at.utcoffset().total_seconds() == 0
    assert record.created_at.tzinfo == UTC


def test_pipeline_name_is_unique(db_session) -> None:
    db_session.add_all([Pipeline(name="Sales"), Pipeline(name="Sales")])

    with pytest.raises(IntegrityError):
        db_session.commit()

    db_session.rollback()


def test_pipeline_stage_relationship_and_defaults(db_session) -> None:
    pipeline = Pipeline(name="Sales")
    stage = PipelineStage(name="Appointment Booking", sort_order=1, pipeline=pipeline)
    db_session.add(pipeline)
    db_session.commit()

    assert stage.pipeline is pipeline
    assert pipeline.stages == [stage]
    assert stage.is_won is False
    assert stage.is_lost is False


def test_deal_relationships_and_usd_amount(db_session) -> None:
    owner = User(
        name="Sales Rep",
        email="rep@crm.local",
        password_hash="unused",
        role="rep",
        team="sales",
    )
    company = Company(name="Acme", owner=owner)
    contact = Contact(first_name="Ada", last_name="Lovelace", owner=owner, company=company)
    pipeline = Pipeline(name="Sales")
    stage = PipelineStage(name="Appointment Booking", sort_order=1, pipeline=pipeline)
    deal = Deal(
        name="Acme opportunity",
        pipeline=pipeline,
        stage=stage,
        company=company,
        owner=owner,
        primary_contact=contact,
        amount=Decimal("1250.50"),
    )
    db_session.add(deal)
    db_session.commit()
    db_session.refresh(deal)

    assert deal.pipeline is pipeline
    assert deal.stage is stage
    assert deal.company is company
    assert deal.owner is owner
    assert deal.primary_contact is contact
    assert deal.amount == Decimal("1250.50")
    assert deal.priority == "medium"
    assert deal.expected_close_date is None


def test_pipeline_stage_cannot_be_both_won_and_lost(db_session) -> None:
    pipeline = Pipeline(name="Sales")
    db_session.add(pipeline)
    db_session.flush()
    db_session.add(
        PipelineStage(
            pipeline_id=pipeline.id,
            name="Invalid stage",
            sort_order=1,
            is_won=True,
            is_lost=True,
        )
    )

    with pytest.raises(IntegrityError):
        db_session.commit()

    db_session.rollback()

def test_pipeline_stage_sort_order_is_unique_within_pipeline(db_session) -> None:
    pipeline = Pipeline(name="Sales")
    db_session.add(pipeline)
    db_session.flush()
    db_session.add_all(
        [
            PipelineStage(pipeline_id=pipeline.id, name="First", sort_order=1),
            PipelineStage(pipeline_id=pipeline.id, name="Duplicate", sort_order=1),
        ]
    )

    with pytest.raises(IntegrityError):
        db_session.commit()

    db_session.rollback()


@pytest.mark.parametrize(
    ("priority", "amount"),
    [("urgent", Decimal("10.00")), ("medium", Decimal("-0.01"))],
)
def test_deal_constraints(db_session, priority: str, amount: Decimal) -> None:
    db_session.add(
        Deal(
            name="Invalid deal",
            pipeline_id=UUID(int=1),
            stage_id=UUID(int=2),
            company_id=UUID(int=3),
            owner_id=UUID(int=4),
            priority=priority,
            amount=amount,
        )
    )

    with pytest.raises(IntegrityError):
        db_session.commit()

    db_session.rollback()