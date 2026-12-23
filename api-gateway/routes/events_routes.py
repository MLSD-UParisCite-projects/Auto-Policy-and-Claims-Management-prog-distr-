import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import Any, AsyncIterator, Optional

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import StreamingResponse
from redis.exceptions import RedisError

from auth.jwt_auth import current_user
from auth.users import UserInfo
from core.errors import ProblemError, problem_responses
from core.settings import get_settings

router = APIRouter(prefix="/api/v1/events", tags=["Events (SSE)"])

logger = logging.getLogger("api-gateway")


def format_sse(event: str, data: str, event_id: Optional[str] = None) -> str:
    lines = []
    if event_id is not None:
        lines.append(f"id: {event_id}")
    lines.append(f"event: {event}")
    lines.append(f"data: {data}")
    return "\n".join(lines) + "\n\n"


def _sse_event_name(cloudevent: dict[str, Any]) -> str:
    ce_type = str(cloudevent.get("type") or "claim.event")
    return ce_type.removeprefix("com.autoinsure.")


def _visible_to_user(cloudevent: dict[str, Any], user: UserInfo) -> bool:
    if user.role in ("adjuster", "admin"):
        return True
    data = cloudevent.get("data")
    if not isinstance(data, dict):
        return False
    return data.get("clientId") == user.client_id


async def stream_claim_events(
    redis: Any,
    user: UserInfo,
    stream: str,
    last_event_id: Optional[str] = None,
    block_ms: int = 15000,
    request: Optional[Request] = None,
    max_events: Optional[int] = None,
) -> AsyncIterator[str]:
    """Lit le Redis Stream `claims.events` et diffuse les événements filtrés en format SSE."""
    cursor = last_event_id.strip() if last_event_id and last_event_id.strip() else "$"
    emitted = 0

    while True:
        if request is not None and await request.is_disconnected():
            break
        if max_events is not None and emitted >= max_events:
            break

        try:
            response = await redis.xread({stream: cursor}, count=20, block=block_ms)
        except asyncio.CancelledError:
            raise
        except RedisError as exc:
            logger.warning("sse_redis_unavailable", extra={"error": str(exc), "stream": stream})
            await asyncio.sleep(1.0)
            continue

        if not response:
            now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            yield format_sse("ping", json.dumps({"time": now}))
            emitted += 1
            continue

        for _, messages in response:
            for msg_id, fields in messages:
                cursor = msg_id
                raw = fields.get("event") if isinstance(fields, dict) else None
                if not isinstance(raw, str):
                    continue
                try:
                    payload = json.loads(raw)
                except ValueError:
                    continue
                if not isinstance(payload, dict) or not _visible_to_user(payload, user):
                    continue

                yield format_sse(_sse_event_name(payload), raw, event_id=str(msg_id))
                emitted += 1
                if max_events is not None and emitted >= max_events:
                    return


@router.get(
    "/stream",
    responses=problem_responses(401, 503),
    summary="Flux temps réel SSE des événements sinistres (filtré par rôle/client, supporte Last-Event-ID)",
)
async def events_stream(
    request: Request,
    user: UserInfo = Depends(current_user),
    last_event_id: Optional[str] = Header(None, alias="Last-Event-ID"),
    last_event_id_query: Optional[str] = Query(None, alias="lastEventId"),
) -> StreamingResponse:
    redis = getattr(request.app.state, "redis", None)
    if redis is None:
        raise ProblemError(503, "events-unavailable", "Le bus d'événements Redis n'est pas disponible.")

    settings = get_settings()
    resume_id = last_event_id or last_event_id_query
    generator = stream_claim_events(
        redis=redis,
        user=user,
        stream=settings.events_stream,
        last_event_id=resume_id,
        block_ms=settings.sse_ping_interval_ms,
        request=request,
    )
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
