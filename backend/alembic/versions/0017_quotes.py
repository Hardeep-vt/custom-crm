"""Join the customer feedback and quote schema migration branches."""

revision = "0017_quotes"
down_revision = ("0016_customer_feedback_fields", "0017_quote_schema")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
