import asyncio
import hashlib
import json
import logging
from datetime import timedelta

from pydantic import BaseModel
from sqlalchemy import delete
from sqlmodel.ext.asyncio.session import AsyncSession

from db.models import IdempotencyKeyRow, utcnow
from db.session import SessionFactory

logger = logging.getLogger("claim-service")


def canonical_hash(payload: BaseModel) -> str:
    """Calcule le SHA-256 canonique du corps JSON (insensible à l'ordre des clés et camel/snake_case)."""
    canonical = json.dumps(
        payload.model_dump(mode="json", by_alias=True),
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


async def purge_expired_keys(session: AsyncSession, ttl_hours: int = 24) -> int:
    """Supprime les clés d'idempotence âgées de plus de `ttl_hours` heures."""
    cutoff = utcnow() - timedelta(hours=ttl_hours)
    result = await session.exec(delete(IdempotencyKeyRow).where(IdempotencyKeyRow.created_at < cutoff))
    await session.commit()
    return int(result.rowcount or 0)


async def run_idempotency_purge_loop(
    session_factory: SessionFactory,
    interval_seconds: int = 86400,
    ttl_hours: int = 24,
) -> None:
    """Tâche de fond quotidienne qui purge les anciennes clés d'idempotence."""
    while True:
        await asyncio.sleep(interval_seconds)
        try:
            async with session_factory() as session:
                deleted = await purge_expired_keys(session, ttl_hours=ttl_hours)
            if deleted:
                logger.info("idempotency_keys_purged", extra={"deleted": deleted})
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("idempotency_purge_failed")
