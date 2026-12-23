import asyncio
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request
from redis.asyncio import Redis

from core.errors import register_exception_handlers
from core.logging import add_gateway_middleware, setup_logging
from core.settings import get_settings
from routes.auth_routes import router as auth_router
from routes.dashboard_routes import router as dashboard_router
from routes.events_routes import router as events_router
from routes.proxy_routes import router as proxy_router

settings = get_settings()
setup_logging(settings.service_name, settings.log_level)


@asynccontextmanager
async def lifespan(app: FastAPI):
    cfg = get_settings()
    http_client = httpx.AsyncClient(
        timeout=httpx.Timeout(10.0, connect=2.0),
        limits=httpx.Limits(max_connections=100),
    )
    app.state.http_client = http_client

    redis = None
    if cfg.redis_enabled:
        redis = Redis.from_url(cfg.redis_url, decode_responses=True)
    app.state.redis = redis

    yield

    if redis is not None:
        await redis.aclose()
    await http_client.aclose()


app = FastAPI(
    title="API Gateway - Gestion Polices & Sinistres Auto",
    description=(
        "Point d'entrée unique sécurisé (BFF / API Gateway v2) avec authentification JWT en cookie httpOnly, "
        "scoping par rôle/client, anti-spoofing et routage vers policy-service, claim-service et assessment-service."
    ),
    version=settings.version,
    lifespan=lifespan,
)

register_exception_handlers(app)
add_gateway_middleware(app, settings.service_name)
app.include_router(auth_router)
app.include_router(dashboard_router)
app.include_router(events_router)
app.include_router(proxy_router)


@app.get("/api/v1/openapi.json", include_in_schema=False)
async def public_openapi():
    return app.openapi()


@app.get("/health", tags=["Health"])
@app.get("/health/live", tags=["Health"])
async def health_live():
    return {"status": "UP", "service": settings.service_name, "version": settings.version}


@app.get("/health/ready", tags=["Health"])
async def health_ready(request: Request):
    redis = getattr(request.app.state, "redis", None)
    redis_status = "DISABLED"
    if redis is not None:
        try:
            await asyncio.wait_for(redis.ping(), timeout=2.0)
            redis_status = "UP"
        except Exception:
            redis_status = "DOWN"
    return {
        "status": "READY",
        "service": settings.service_name,
        "version": settings.version,
        "checks": {"redis": redis_status},
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=settings.http_port, reload=True)
