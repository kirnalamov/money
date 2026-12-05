"""Account flag: include balance in total capital."""
from alembic import op
import sqlalchemy as sa

revision = "c3e5f7a9b1d2"
down_revision = "b8d4e0f2a1c3"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("accounts", sa.Column("include_in_total", sa.Boolean, nullable=False, server_default=sa.true()))


def downgrade():
    op.drop_column("accounts", "include_in_total")
