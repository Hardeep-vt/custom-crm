from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import User
from app.schemas import UserCreate, UserRead
from app.security import current_user, hash_password, require_lead

router = APIRouter(prefix="/api/users", tags=["users"])


@router.post("", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    db: Session = Depends(get_db),
    _lead: User = Depends(require_lead),
) -> User:
    """Create a user account; only an authenticated lead may do this."""
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Name must not be blank")

    user = User(
        name=name,
        email=str(payload.email).strip().lower(),
        password_hash=hash_password(payload.password),
        role=payload.role,
        team=payload.team,
        is_active=True,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with this email already exists",
        ) from exc
    db.refresh(user)
    return user


@router.get("", response_model=list[UserRead])
def list_users(
    db: Session = Depends(get_db),
    _user: User = Depends(current_user),
) -> list[User]:
    """List active users for assignment and owner dropdowns."""
    return list(
        db.scalars(
            select(User)
            .where(User.is_active.is_(True))
            .order_by(User.name, User.email)
        )
    )
