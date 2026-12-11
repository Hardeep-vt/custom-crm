import argparse

from pwdlib import PasswordHash
from sqlalchemy import select
from sqlalchemy.engine import make_url

from app.config import get_settings
from app.db import SessionLocal
from app.models import User

# These credentials are for local or isolated demo-branch development only.
DEVELOPMENT_USERS = (
    ("Development Sales Lead", "lead@crm.local", "arjunDev2026!", "lead", "sales"),
    ("Development Sales Rep 1", "rep1@crm.local", "RepOneDev2026!", "rep", "sales"),
    ("Development Sales Rep 2", "rep2@crm.local", "RepTwoDev2026!", "rep", "sales"),
    ("Development Sales Rep 3", "rep3@crm.local", "RepThreeDev2026!", "rep", "sales"),
    (
        "Development Presentation User",
        "presentation@crm.local",
        "PresentationDev2026!",
        "rep",
        "presentation",
    ),
)

LOCAL_DATABASE_HOSTS = {"localhost", "127.0.0.1", "::1"}


def seed_users(*, allow_remote: bool = False) -> tuple[int, int]:
    """Create missing sample users, refusing remote DBs unless explicitly allowed."""
    database_url = make_url(get_settings().database_url)
    if (
        database_url.host
        and database_url.host.lower() not in LOCAL_DATABASE_HOSTS
        and not allow_remote
    ):
        raise SystemExit(
            "Refusing to seed a remote database. For an isolated Neon demo branch only, "
            "rerun with --allow-remote. Never seed production."
        )

    emails = [user[1] for user in DEVELOPMENT_USERS]
    password_hash = PasswordHash.recommended()
    created = 0

    with SessionLocal.begin() as session:
        existing_emails = set(
            session.scalars(select(User.email).where(User.email.in_(emails)))
        )
        for name, email, password, role, team in DEVELOPMENT_USERS:
            if email in existing_emails:
                continue
            session.add(
                User(
                    name=name,
                    email=email,
                    password_hash=password_hash.hash(password),
                    role=role,
                    team=team,
                    is_active=True,
                )
            )
            created += 1

    return created, len(DEVELOPMENT_USERS) - created


def main() -> None:
    """Seed a local database or an explicitly selected isolated demo branch."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--allow-remote",
        action="store_true",
        help="allow seeding a remote isolated demo branch; never use for production",
    )
    args = parser.parse_args()
    created, skipped = seed_users(allow_remote=args.allow_remote)
    print(f"Created {created} development users; skipped {skipped} existing emails.")


if __name__ == "__main__":
    main()