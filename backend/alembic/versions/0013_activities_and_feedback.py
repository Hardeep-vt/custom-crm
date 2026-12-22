"""Add activities and customer_feedback tables.

Revision ID: 0013_activities_and_feedback
Revises: 0012_task_deal_id
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0013_activities_and_feedback"
down_revision: str | None = "0012_task_deal_id"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "activities",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("activity_type", sa.String(length=24), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("details", sa.Text(), nullable=True),
        sa.Column("outcome", sa.String(length=200), nullable=True),
        sa.Column("next_steps", sa.Text(), nullable=True),
        sa.Column("direction", sa.String(length=16), nullable=True),
        sa.Column("duration_minutes", sa.Integer(), nullable=True),
        sa.Column(
            "occurred_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "company_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("companies.id", ondelete="CASCADE"),
            nullable=True,
        ),
        sa.Column(
            "contact_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("contacts.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "deal_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("deals.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_by_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "activity_type IN ('meeting', 'call', 'email', 'note')",
            name="ck_activities_type",
        ),
        sa.CheckConstraint(
            "direction IS NULL OR direction IN ('outbound', 'inbound')",
            name="ck_activities_direction",
        ),
        sa.CheckConstraint(
            "duration_minutes IS NULL OR duration_minutes >= 0",
            name="ck_activities_duration_nonnegative",
        ),
    )
    op.create_index(
        "ix_activities_company_occurred",
        "activities",
        ["company_id", "occurred_at"],
    )
    op.create_index(
        "ix_activities_contact_occurred",
        "activities",
        ["contact_id", "occurred_at"],
    )
    op.create_index(
        "ix_activities_deal_occurred",
        "activities",
        ["deal_id", "occurred_at"],
    )

    op.create_table(
        "customer_feedback",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "company_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("companies.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "author_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("sentiment", sa.String(length=16), nullable=False),
        sa.Column("rating", sa.Integer(), nullable=True),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("recorded_at", sa.Date(), nullable=False),
        sa.CheckConstraint(
            "sentiment IN ('positive', 'neutral', 'negative')",
            name="ck_customer_feedback_sentiment",
        ),
        sa.CheckConstraint(
            "rating IS NULL OR (rating >= 1 AND rating <= 5)",
            name="ck_customer_feedback_rating",
        ),
    )
    op.create_index(
        "ix_customer_feedback_company_recorded",
        "customer_feedback",
        ["company_id", "recorded_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_customer_feedback_company_recorded", table_name="customer_feedback")
    op.drop_table("customer_feedback")
    op.drop_index("ix_activities_deal_occurred", table_name="activities")
    op.drop_index("ix_activities_contact_occurred", table_name="activities")
    op.drop_index("ix_activities_company_occurred", table_name="activities")
    op.drop_table("activities")
