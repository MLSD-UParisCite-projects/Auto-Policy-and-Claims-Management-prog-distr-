from contextlib import asynccontextmanager

from fastapi import FastAPI

from controllers.policy_controller import router as policy_router
from controllers.quote_controller import router as quote_router
from core.errors import register_exception_handlers
from core.logging import add_request_logging, setup_logging
from core.settings import get_settings
from db.session import dispose_engine

# ==============================================================================
# NOTE D'ARCHITECTURE (RAPPEL) :
# 1. Communication Utilisateur <-> Microservice : API REST (FastAPI sur le port 8080)
# 2. Communication Inter-Microservices (claim-service <-> policy-service) :
#    -> TODO (Phase suivante quand on commence le microservice de claims) : Ajouter un serveur gRPC (ex: port 50051) avec Protobuf
#       pour que claim-service vérifie les polices auprès de policy-service via gRPC.
# ==============================================================================

settings = get_settings()
setup_logging(settings.service_name, settings.log_level)


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    await dispose_engine()


app = FastAPI(
    title="Microservice Gestion des Polices d'Assurance Auto",
    description="Service REST pour gérer les contrats d'assurance automobile",
    version=settings.version,
    lifespan=lifespan,
)

register_exception_handlers(app)
add_request_logging(app, settings.service_name)
app.include_router(policy_router)
app.include_router(quote_router)


@app.get("/health", tags=["Health"])
def health_check():
    return {"status": "UP", "service": settings.service_name, "version": settings.version}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=settings.http_port, reload=True)
