import asyncio
from contextlib import asynccontextmanager, suppress

from fastapi import Depends, FastAPI
from sqlalchemy import text
from sqlmodel.ext.asyncio.session import AsyncSession

from controllers.claim_controller import router as claim_router
from core.errors import ProblemError, register_exception_handlers
from core.idempotency import run_idempotency_purge_loop
from core.logging import add_request_logging, setup_logging
from core.settings import get_settings
from db.session import dispose_engine, get_session, new_session
from services.policy_grpc import PolicyGrpcClient

settings = get_settings()
setup_logging(settings.service_name, settings.log_level)


@asynccontextmanager
async def lifespan(app: FastAPI):
    policy_client = PolicyGrpcClient(settings.policy_grpc_target, timeout=settings.policy_grpc_timeout)
    app.state.policy_client = policy_client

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


@app.get("/health/ready", tags=["Health"])
async def health_ready(session: AsyncSession = Depends(get_session)):
    try:
        await asyncio.wait_for(session.exec(text("SELECT 1")), timeout=2.0)
    except Exception as exc:
        raise ProblemError(503, "database-unavailable", f"Base de données indisponible : {exc}") from exc
    return {"status": "READY", "service": settings.service_name, "version": settings.version}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=settings.http_port, reload=True)
