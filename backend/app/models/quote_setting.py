from typing import Any

from sqlalchemy import JSON, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.base import UUIDTimestampMixin


class QuoteSetting(UUIDTimestampMixin, Base):
    __tablename__ = "quote_settings"
    __table_args__ = (UniqueConstraint("feature", "key"),)

    feature: Mapped[str] = mapped_column(String(40))
    key: Mapped[str] = mapped_column(String(36))
    data: Mapped[dict[str, Any]] = mapped_column(JSON)
