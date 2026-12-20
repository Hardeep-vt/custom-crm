from uuid import UUID

from sqlalchemy import ForeignKey, Index, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models.base import UUIDTimestampMixin
from app.models.user import User


class ContactNote(UUIDTimestampMixin, Base):
    """A dated text note about a contact."""

    __tablename__ = "contact_notes"
    __table_args__ = (Index("ix_contact_notes_contact_created", "contact_id", "created_at"),)

    contact_id: Mapped[UUID] = mapped_column(
        ForeignKey("contacts.id", ondelete="CASCADE"), nullable=False
    )
    author_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)

    contact: Mapped["Contact"] = relationship(back_populates="notes")
    author: Mapped[User] = relationship(lazy="joined")
