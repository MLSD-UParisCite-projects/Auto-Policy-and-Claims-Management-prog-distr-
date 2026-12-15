from fastapi import FastAPI

from controllers.claim_controller import router as claim_router
from core.errors import register_exception_handlers
from core.logging import add_request_logging, setup_logging
from core.settings import get_settings

settings = get_settings()
setup_logging(settings.service_name, settings.log_level)

app = FastAPI(
    title="Microservice Gestion des Sinistres Auto",
    description="Service REST pour gérer les déclarations de sinistres automobiles",
    version=settings.version,
)

register_exception_handlers(app)
add_request_logging(app, settings.service_name)
app.include_router(claim_router)


@app.get("/health", tags=["Health"])
def health_check():
    return {"status": "UP", "service": settings.service_name, "version": settings.version}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=settings.http_port, reload=True)
