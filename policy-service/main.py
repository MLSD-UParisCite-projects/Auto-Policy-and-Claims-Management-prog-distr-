from contextlib import asynccontextmanager

from fastapi import FastAPI

from controllers.policy_controller import router as policy_router
from controllers.quote_controller import router as quote_router
from core.errors import register_exception_handlers
from core.logging import add_request_logging, setup_logging
from core.settings import get_settings
from db.session import dispose_engine, new_session
from grpc_api.server import start_grpc_server

# ==============================================================================
# NOTE D'ARCHITECTURE (RAPPEL) :
# 1. Communication Utilisateur <-> Microservice : API REST (FastAPI sur le port 8080)
# 2. Communication Inter-Microservices (claim-service <-> policy-service) :
#    -> gRPC (port 50051, contrat protos/policy/v1/policy.proto) : claim-service appelle
#       GetPolicy et CheckCoverage. Le serveur gRPC tourne dans le même processus que FastAPI.
# ==============================================================================

settings = get_settings()
setup_logging(settings.service_name, settings.log_level)


@asynccontextmanager
async def lifespan(_: FastAPI):
    grpc_server = None
    if settings.grpc_enabled:
        grpc_server, _ = await start_grpc_server(new_session, settings.grpc_port)
    yield
    if grpc_server is not None:
        await grpc_server.stop(grace=5)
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
