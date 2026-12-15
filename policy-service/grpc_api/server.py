import logging
from typing import Tuple

import grpc
from grpc_health.v1 import health, health_pb2, health_pb2_grpc
from grpc_reflection.v1alpha import reflection
from policy.v1 import policy_pb2, policy_pb2_grpc

from db.session import SessionFactory
from grpc_api.policy_servicer import PolicyServicer

SERVICE_NAME = policy_pb2.DESCRIPTOR.services_by_name["PolicyService"].full_name

logger = logging.getLogger(__name__)


async def start_grpc_server(session_factory: SessionFactory, port: int) -> Tuple[grpc.aio.Server, int]:
    server = grpc.aio.server()
    policy_pb2_grpc.add_PolicyServiceServicer_to_server(PolicyServicer(session_factory), server)

    health_servicer = health.aio.HealthServicer()
    health_pb2_grpc.add_HealthServicer_to_server(health_servicer, server)

    reflection.enable_server_reflection((SERVICE_NAME, health.SERVICE_NAME, reflection.SERVICE_NAME), server)

    bound_port = server.add_insecure_port(f"[::]:{port}")
    await server.start()
    for name in (SERVICE_NAME, ""):
        await health_servicer.set(name, health_pb2.HealthCheckResponse.SERVING)
    logger.info("gRPC server started", extra={"grpc_port": bound_port})
    return server, bound_port
