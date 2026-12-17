"""Track contact company affiliations over time.

Revision ID: 0007_contact_history
Revises: 0006_contact_role
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0007_contact_history"
down_revision: str | None = "0006_contact_role"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "contact_company_history",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("contact_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("company_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["contact_id"], ["contacts.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_contact_company_history_contact_dates",
        "contact_company_history",
        ["contact_id", "started_at"],
    )
    op.create_index(
        "ix_contact_company_history_company_ended",
        "contact_company_history",
        ["company_id", "ended_at"],
    )
    op.execute(
        sa.text(
            """
            INSERT INTO contact_company_history
                (id, created_at, updated_at, contact_id, company_id, started_at, ended_at)
            SELECT gen_random_uuid(), created_at, updated_at, id, company_id, created_at, NULL
            FROM contacts
            WHERE company_id IS NOT NULL
            """
        )
    )


def downgrade() -> None:
    op.drop_index("ix_contact_company_history_company_ended", table_name="contact_company_history")
    op.drop_index("ix_contact_company_history_contact_dates", table_name="contact_company_history")
    op.drop_table("contact_company_history")
