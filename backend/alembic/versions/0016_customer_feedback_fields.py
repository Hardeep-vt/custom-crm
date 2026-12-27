"""Align customer feedback with the manual feedback fields."""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0016_customer_feedback_fields"
down_revision: str | None = "0015_deal_initial_snapshot"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.drop_index("ix_customer_feedback_company_recorded", table_name="customer_feedback")
    op.drop_constraint("ck_customer_feedback_sentiment", "customer_feedback", type_="check")
    op.add_column(
        "customer_feedback",
        sa.Column("contact_id", sa.Uuid(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_customer_feedback_contact_id_contacts",
        "customer_feedback",
        "contacts",
        ["contact_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.alter_column("customer_feedback", "author_id", new_column_name="logged_by")
    op.alter_column("customer_feedback", "summary", new_column_name="text")
    op.alter_column(
        "customer_feedback",
        "recorded_at",
        new_column_name="received_at",
        existing_type=sa.Date(),
        type_=sa.DateTime(timezone=True),
        postgresql_using="recorded_at::timestamp with time zone",
    )
    op.add_column(
        "customer_feedback",
        sa.Column("source", sa.String(length=120), nullable=False, server_default="Manual"),
    )
    op.alter_column("customer_feedback", "source", server_default=None)
    op.drop_column("customer_feedback", "sentiment")
    op.create_index(
        "ix_customer_feedback_company_received",
        "customer_feedback",
        ["company_id", "received_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_customer_feedback_company_received", table_name="customer_feedback")
    op.add_column(
        "customer_feedback",
        sa.Column("sentiment", sa.String(length=16), nullable=False, server_default="positive"),
    )
    op.alter_column("customer_feedback", "sentiment", server_default=None)
    op.alter_column("customer_feedback", "received_at", new_column_name="recorded_at", type_=sa.Date())
    op.alter_column("customer_feedback", "text", new_column_name="summary")
    op.alter_column("customer_feedback", "logged_by", new_column_name="author_id")
    op.drop_column("customer_feedback", "source")
    op.drop_constraint(
        "fk_customer_feedback_contact_id_contacts", "customer_feedback", type_="foreignkey"
    )
    op.drop_column("customer_feedback", "contact_id")
    op.create_check_constraint(
        "ck_customer_feedback_sentiment",
        "customer_feedback",
        "sentiment IN ('positive', 'neutral', 'negative')",
    )
    op.create_index(
        "ix_customer_feedback_company_recorded",
        "customer_feedback",
        ["company_id", "recorded_at"],
    )
