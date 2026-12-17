"""Add dated company context notes.

Revision ID: 0004_company_notes
Revises: 0003_companies
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0004_company_notes"
down_revision: str | None = "0003_companies"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "company_notes",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("company_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("author_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["company_id"], ["companies.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["author_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_company_notes_company_created",
        "company_notes",
        ["company_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_company_notes_company_created", table_name="company_notes")
    op.drop_table("company_notes")
