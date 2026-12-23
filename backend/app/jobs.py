import json

from app.db import SessionLocal
from app.services.notifications import run_scheduled_reminders


def main() -> None:
    """Run all scheduled reminder jobs once against the configured database."""
    with SessionLocal() as db:
        result = run_scheduled_reminders(db)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
