"""Store the internal approval requests and decisions for each quote."""

import sqlalchemy as sa

from alembic import op

revision = "0019_quote_approvals"
down_revision = "0018_quote_portal_events"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "quote_approvals",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column("quote_id", sa.Uuid(), sa.ForeignKey("quotes.id"), nullable=False),
        sa.Column("attempt", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("requester_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("request_note", sa.String(2000), nullable=False),
        sa.Column("reviewer_id", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("review_note", sa.String(2000), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("quote_id", "attempt"),
        sa.CheckConstraint("attempt > 0", name="ck_quote_approvals_positive_attempt"),
        sa.CheckConstraint(
            "(status = 'pending' AND reviewer_id IS NULL AND reviewed_at IS NULL) OR "
            "(status IN ('approved', 'rejected') "
            "AND reviewer_id IS NOT NULL AND reviewed_at IS NOT NULL)",
            name="ck_quote_approvals_review",
        ),
    )
    op.create_index(
        "ix_quote_approvals_status_created_at", "quote_approvals", ["status", "created_at"]
    )


def downgrade() -> None:
    op.drop_table("quote_approvals")
