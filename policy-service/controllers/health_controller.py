import asyncio

from fastapi import APIRouter, Depends, Request
from sqlalchemy import text
from sqlmodel.ext.asyncio.session import AsyncSession

from core.errors import ProblemError, problem_responses
from core.settings import get_settings
from db.session import get_session

router = APIRouter(prefix="/health", tags=["Health"])

CHECK_TIMEOUT = 2.0


@router.get("", summary="État du service")
async def health():
    settings = get_settings()
    return {"status": "UP", "service": settings.service_name, "version": settings.version}


@router.get("/live", summary="Le processus répond (liveness probe)")
async def live():
    return {"status": "UP"}


async def _redis_status(request: Request) -> str:
    redis = getattr(request.app.state, "redis", None)
    if redis is None:
        return "DISABLED"
    try:
        await asyncio.wait_for(redis.ping(), CHECK_TIMEOUT)
        return "UP"
    except Exception:
        return "DOWN"


@router.get(
    "/ready",
    summary="Le service peut recevoir du trafic (readiness probe)",
    responses=problem_responses(503),
)
async def ready(request: Request, session: AsyncSession = Depends(get_session)):
    try:
        await asyncio.wait_for(session.exec(text("SELECT 1")), CHECK_TIMEOUT)
    except Exception:
        raise ProblemError(503, "database-unavailable", "La base de données est injoignable.") from None
    return {"status": "UP", "checks": {"database": "UP", "redis": await _redis_status(request)}}
