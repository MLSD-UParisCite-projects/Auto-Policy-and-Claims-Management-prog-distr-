import asyncio
import logging
from typing import Iterable, Tuple

from redis.asyncio import Redis
from redis.exceptions import RedisError, ResponseError

from db.session import SessionFactory
from events.handlers import handle_event

logger = logging.getLogger(__name__)

Message = Tuple[str, dict]


class ClaimEventsConsumer:
    def __init__(
        self,
        redis: Redis,
        session_factory: SessionFactory,
        stream: str,
        group: str,
        consumer: str,
        claim_idle_ms: int = 60000,
        block_ms: int = 5000,
        retry_delay: float = 2.0,
    ):
        self.redis = redis
        self.session_factory = session_factory
        self.stream = stream
        self.group = group
        self.consumer = consumer
        self.claim_idle_ms = claim_idle_ms
        self.block_ms = block_ms
        self.retry_delay = retry_delay

    async def ensure_group(self) -> None:
        try:
            await self.redis.xgroup_create(self.stream, self.group, id="$", mkstream=True)
        except ResponseError as exc:
            if "BUSYGROUP" not in str(exc):
                raise

    async def process(self, messages: Iterable[Message]) -> int:
        acked = 0
        for message_id, fields in messages:
            try:
                async with self.session_factory() as session:
                    await handle_event(session, fields.get("event"))
            except Exception:
                logger.exception("event processing failed, left pending", extra={"message_id": message_id})
                continue
            await self.redis.xack(self.stream, self.group, message_id)
            acked += 1
        return acked

    async def reclaim(self) -> int:
        _, messages, _ = await self.redis.xautoclaim(
            self.stream, self.group, self.consumer, min_idle_time=self.claim_idle_ms, start_id="0-0", count=50
        )
        return await self.process(messages)

    async def poll(self) -> int:
        response = await self.redis.xreadgroup(
            self.group, self.consumer, {self.stream: ">"}, count=10, block=self.block_ms
        )
        return sum([await self.process(messages) for _, messages in response or []])

    async def run(self) -> None:
        logger.info("claim events consumer started", extra={"stream": self.stream, "consumer": self.consumer})
        group_ready = False
        while True:
            try:
                if not group_ready:
                    await self.ensure_group()
                    group_ready = True
                await self.reclaim()
                await self.poll()
            except asyncio.CancelledError:
                raise
            except RedisError as exc:
                group_ready = False
                logger.warning("redis unavailable, retrying", extra={"error": str(exc)})
                await asyncio.sleep(self.retry_delay)
