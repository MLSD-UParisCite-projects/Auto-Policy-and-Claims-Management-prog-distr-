from contextlib import asynccontextmanager

from fastapi import FastAPI

from ai import build_assessor
from controllers.assessment_controller import router as assessment_router
from controllers.health_controller import router as health_router
from core.errors import register_exception_handlers
from core.logging import add_request_logging, setup_logging
from core.settings import get_settings
from db.session import dispose_engine

settings = get_settings()
setup_logging(settings.service_name, settings.log_level)


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.assessor = build_assessor(settings)
    yield
    await dispose_engine()


app = FastAPI(
    title="Microservice d'Expertise des Sinistres Auto",
    description="Analyse des photos de dégâts (IA) et score de fraude",
    version=settings.version,
    lifespan=lifespan,
)

register_exception_handlers(app)
add_request_logging(app, settings.service_name)
app.include_router(health_router)
app.include_router(assessment_router)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=settings.http_port, reload=True)
