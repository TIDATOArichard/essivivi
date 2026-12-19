"""Container startup orchestrator for ESSIVIVI Backend.

1. Waits for PostgreSQL/PostGIS availability.
2. Applies Alembic migrations (`alembic upgrade head`).
3. Loads Lomé demo dataset idempotently on first launch.
4. Starts Uvicorn ASGI server (FastAPI + Socket.IO).
"""

import asyncio
import logging
import os
import subprocess
import sys
import time

import psycopg

from app.core.config import settings
from app.db.seed import seed_demo_data
from app.db.session import AsyncSessionLocal

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [essivivi-entrypoint] %(message)s",
)
logger = logging.getLogger("entrypoint")


def wait_for_postgres(max_attempts: int = 30, delay_seconds: float = 2.0) -> None:
    """Wait until PostgreSQL + PostGIS accepts connections."""
    dsn = settings.normalized_database_url.replace("postgresql+psycopg://", "postgresql://", 1)
    for attempt in range(1, max_attempts + 1):
        try:
            with psycopg.connect(dsn, connect_timeout=3) as conn:
                with conn.cursor() as cur:
                    cur.execute("SELECT 1;")
            logger.info("PostgreSQL/PostGIS is ready (attempt %d).", attempt)
            return
        except Exception as exc:
            logger.info(
                "Waiting for PostgreSQL/PostGIS (%d/%d): %s",
                attempt,
                max_attempts,
                exc,
            )
            time.sleep(delay_seconds)
    logger.error("PostgreSQL/PostGIS did not become ready in time.")
    sys.exit(1)


def run_migrations() -> None:
    """Apply Alembic database migrations."""
    logger.info("Running Alembic migrations (alembic upgrade head)...")
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], check=True)
    logger.info("Database migrations applied.")


async def run_initial_seed() -> None:
    """Populate Lomé neighborhoods, beverages, stocks, and demo accounts if empty."""
    async with AsyncSessionLocal() as session:
        summary = await seed_demo_data(session)
        logger.info("Lomé demo data check complete: %s", summary)


def main() -> None:
    wait_for_postgres()
    run_migrations()
    asyncio.run(run_initial_seed())

    port = os.environ.get("PORT", "8000")
    logger.info("Launching ESSIVIVI ASGI server (FastAPI + Socket.IO) on port %s...", port)
    os.execvp(
        sys.executable,
        [
            sys.executable,
            "-m",
            "uvicorn",
            "app.main:asgi_app",
            "--host",
            "0.0.0.0",
            "--port",
            port,
        ],
    )


if __name__ == "__main__":
    main()
