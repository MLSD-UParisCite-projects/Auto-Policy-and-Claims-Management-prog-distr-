import logging
from typing import Any, Optional

from redis.exceptions import RedisError

from core.errors import ProblemError

logger = logging.getLogger("api-gateway")


async def check_login_rate_limit(
    redis: Optional[Any],
    client_ip: str,
    limit: int = 5,
    window_sec: int = 60,
) -> None:
    """Limite les tentatives de connexion à `limit` par `window_sec` secondes et par IP via Redis."""
    if redis is None:
        return
    key = f"rate:login:{client_ip}"
    try:
        count = await redis.incr(key)
        if count == 1:
            await redis.expire(key, window_sec)
    except RedisError as exc:
        logger.warning("rate_limit_redis_unavailable", extra={"error": str(exc)})
        return

    if count > limit:
        raise ProblemError(
            429,
            "rate-limit-exceeded",
            "Trop de tentatives de connexion. Réessayez dans une minute.",
            headers={"Retry-After": str(window_sec)},
        )
