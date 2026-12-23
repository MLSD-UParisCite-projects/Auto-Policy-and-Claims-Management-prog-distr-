import asyncio
from contextlib import asynccontextmanager, suppress

import httpx
from fastapi import Depends, FastAPI, Request
from redis.asyncio import Redis
from sqlalchemy import text
from sqlmodel.ext.asyncio.session import AsyncSession

from controllers.claim_controller import router as claim_router
from core.errors import ProblemError, register_exception_handlers
from core.idempotency import run_idempotency_purge_loop
from core.logging import add_request_logging, setup_logging
from core.settings import get_settings
from db.session import dispose_engine, get_session, new_session
from events.relay import OutboxRelay
from services.assessment_client import AssessmentClient
from services.policy_grpc import PolicyGrpcClient

settings = get_settings()
setup_logging(settings.service_name, settings.log_level)


@asynccontextmanager
async def lifespan(app: FastAPI):
    policy_client = PolicyGrpcClient(settings.policy_grpc_target, timeout=settings.policy_grpc_timeout)
    app.state.policy_client = policy_client

    http_client = httpx.AsyncClient(
        timeout=httpx.Timeout(settings.assessment_timeout),
        limits=httpx.Limits(max_connections=50),
    )
    app.state.http_client = http_client
    app.state.assessment_client = AssessmentClient(
        base_url=settings.assessment_url,
        http_client=http_client,
        timeout=settings.assessment_timeout,
        retries=1,
    )

    redis = None
    relay_task = None
    if settings.outbox_relay_enabled:
        redis = Redis.from_url(settings.redis_url, decode_responses=True)
        app.state.redis = redis
        relay = OutboxRelay(
            redis=redis,
            session_factory=new_session,
            stream=settings.events_stream,
            maxlen=settings.events_maxlen,
            batch_size=settings.outbox_batch_size,
            poll_interval=settings.outbox_poll_interval_seconds,
        )
        relay_task = asyncio.create_task(relay.run())
    else:
        app.state.redis = None

    purge_task = None
    if settings.idempotency_purge_enabled:
        purge_task = asyncio.create_task(
            run_idempotency_purge_loop(
                new_session,
                interval_seconds=settings.idempotency_purge_interval_seconds,
                ttl_hours=settings.idempotency_ttl_hours,
            )
        )
    yield
    if purge_task is not None:
        purge_task.cancel()
        with suppress(asyncio.CancelledError):
            await purge_task
    if relay_task is not None:
        relay_task.cancel()
        with suppress(asyncio.CancelledError):
            await relay_task
    if redis is not None:
        await redis.aclose()
    await http_client.aclose()
    await policy_client.close()
    await dispose_engine()


app = FastAPI(
    title="Microservice Gestion des Sinistres Auto",
    description="Service REST pour gérer les déclarations de sinistres automobiles",
    version=settings.version,
    lifespan=lifespan,
)

register_exception_handlers(app)
add_request_logging(app, settings.service_name)
app.include_router(claim_router)


@app.get("/health", tags=["Health"])
@app.get("/health/live", tags=["Health"])
def health_live():
    return {"status": "UP", "service": settings.service_name, "version": settings.version}


async def _redis_status(request: Request) -> str:
    redis = getattr(request.app.state, "redis", None)
    if redis is None:
        return "DISABLED"
    try:
        await asyncio.wait_for(redis.ping(), timeout=2.0)
        return "UP"
    except Exception:
        return "DOWN"


@app.get("/health/ready", tags=["Health"])
async def health_ready(request: Request, session: AsyncSession = Depends(get_session)):
    try:
        await asyncio.wait_for(session.exec(text("SELECT 1")), timeout=2.0)
    except Exception as exc:
        raise ProblemError(503, "database-unavailable", f"Base de données indisponible : {exc}") from exc
    return {
        "status": "READY",
        "service": settings.service_name,
        "version": settings.version,
        "checks": {"database": "UP", "redis": await _redis_status(request)},
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=settings.http_port, reload=True)
