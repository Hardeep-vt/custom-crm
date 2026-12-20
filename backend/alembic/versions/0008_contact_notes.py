"""Add dated contact notes.

Revision ID: 0008_contact_notes
Revises: 0007_contact_history
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0008_contact_notes"
down_revision: str | None = "0007_contact_history"
branch_labels: Sequence[str] | None = None
depends_on: Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "contact_notes",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("contact_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("author_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["contact_id"], ["contacts.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["author_id"], ["users.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_contact_notes_contact_created", "contact_notes", ["contact_id", "created_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_contact_notes_contact_created", table_name="contact_notes")
    op.drop_table("contact_notes")
