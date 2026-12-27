from typing import Protocol
from uuid import UUID

from app.models import User


class OwnedRecord(Protocol):
    owner_id: UUID


class AuthoredRecord(Protocol):
    author_id: UUID


def can_edit(user: User, record: OwnedRecord) -> bool:#
    """Owners and leads may edit an owned CRM record."""
    return user.role == "lead" or record.owner_id == user.id


def can_manage_note(user: User, note: AuthoredRecord) -> bool:
    """The note's author and leads may change or remove a note."""
    return user.role == "lead" or note.author_id == user.id
