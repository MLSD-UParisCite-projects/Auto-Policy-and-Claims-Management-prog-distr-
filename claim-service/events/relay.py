import asyncio
import json
import logging

from redis.asyncio import Redis
from redis.exceptions import RedisError
from sqlmodel import select

from db.models import OutboxRow, utcnow
from db.session import SessionFactory

logger = logging.getLogger("claim-service")


class OutboxRelay:
    """Relais asynchrone qui publie les événements de la table outbox vers Redis Streams."""

    def __init__(
        self,
        redis: Redis,
        session_factory: SessionFactory,
        stream: str = "claims.events",
        maxlen: int = 10000,
        batch_size: int = 50,
        poll_interval: float = 0.5,
    ) -> None:
        self.redis = redis
        self.session_factory = session_factory
        self.stream = stream
        self.maxlen = maxlen
        self.batch_size = batch_size
        self.poll_interval = poll_interval

    async def publish_batch(self) -> int:
        published = 0
        async with self.session_factory() as session:
            stmt = (
                select(OutboxRow)
                .where(OutboxRow.published_at.is_(None))
                .order_by(OutboxRow.created_at.asc())
                .limit(self.batch_size)
            )
            conn = await session.connection()
            if conn.dialect.name == "postgresql":
                stmt = stmt.with_for_update(skip_locked=True)

            rows = list((await session.exec(stmt)).all())
            if not rows:
                return 0

            for row in rows:
                encoded = json.dumps(row.payload, ensure_ascii=False)
                try:
                    await self.redis.xadd(
                        self.stream,
                        {"event": encoded},
                        maxlen=self.maxlen,
                        approximate=True,
                    )
                except RedisError as exc:
                    logger.warning(
                        "outbox_redis_unavailable",
                        extra={"event_id": row.id, "stream": self.stream, "error": str(exc)},
                    )
                    break
                row.published_at = utcnow()
                session.add(row)
                published += 1

            if published:
                await session.commit()
                logger.info("outbox_events_published", extra={"count": published, "stream": self.stream})
        return published

    async def run(self) -> None:
        logger.info("outbox_relay_started", extra={"stream": self.stream, "poll_interval": self.poll_interval})
        while True:
            try:
                await self.publish_batch()
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("outbox_relay_error")
            await asyncio.sleep(self.poll_interval)
