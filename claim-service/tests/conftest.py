import asyncio
import os
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import pool, text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlmodel import SQLModel
from sqlmodel.ext.asyncio.session import AsyncSession

os.environ.setdefault("IDEMPOTENCY_PURGE_ENABLED", "false")
os.environ.setdefault("OUTBOX_RELAY_ENABLED", "false")

import db.models  # noqa: F401
from core.errors import ProblemError
from db.session import get_session
from main import app
from scripts.seed import seed
from services.assessment_client import get_assessment_client
from services.policy_grpc import CoverageDecision, get_policy_client


class StubAssessmentClient:
    """Stub léger par défaut pour les tests unitaires API."""

    def __init__(self) -> None:
        self.assessments: dict[str, dict] = {}
        self.unavailable = False

    async def fetch_assessment(self, assessment_id: str, request_id=None):
        if self.unavailable:
            return None, True
        return self.assessments.get(assessment_id), False


class StubPolicyClient:
    """Stub léger par défaut pour les tests unitaires API (sans réseau gRPC)."""

    def __init__(self) -> None:
        self.calls = 0
        self.mode = "active"

    async def check_coverage(self, policy_id: str, incident_date: date, claimed_amount: float) -> CoverageDecision:
        self.calls += 1
        if self.mode == "boom":
            raise RuntimeError("secret-internal-failure")
        if self.mode == "not_found" or policy_id == "POL-9999":
            raise ProblemError(404, "policy-not-found", f"La police '{policy_id}' n'existe pas dans policy-service.")
        if self.mode == "suspended" or policy_id == "POL-2026-002":
            return CoverageDecision(
                covered=False,
                reasons=[f"La police '{policy_id}' n'est pas active (statut actuel : SUSPENDED)."],
                payable_amount=0.0,
                deductible=300.0,
                coverage_limit=25000.0,
                client_id="CLI-002",
                coverage_type="TIERS",
            )
        payable = min(max(0.0, claimed_amount - 300.0), 25000.0)
        return CoverageDecision(
            covered=True,
            reasons=[],
            payable_amount=round(payable, 2),
            deductible=300.0,
            coverage_limit=25000.0,
            client_id="CLI-001",
            coverage_type="TOUS_RISQUES",
        )

    async def get_policy(self, policy_id: str):
        return {"policyId": policy_id, "clientId": "CLI-001", "status": "ACTIVE"}


@pytest.fixture
def engine(tmp_path):
    url = os.getenv("TEST_DATABASE_URL") or f"sqlite+aiosqlite:///{tmp_path / 'test.db'}"
    engine = create_async_engine(url, poolclass=pool.NullPool)

    async def reset():
        async with engine.begin() as conn:
            await conn.run_sync(SQLModel.metadata.drop_all)
            await conn.run_sync(SQLModel.metadata.create_all)
            if conn.dialect.name == "postgresql":
                await conn.execute(text("CREATE SEQUENCE IF NOT EXISTS claim_id_seq START 1"))
                await conn.execute(text("ALTER SEQUENCE claim_id_seq RESTART WITH 1"))
        async with AsyncSession(engine, expire_on_commit=False) as session:
            await seed(session)

    asyncio.run(reset())
    yield engine
    asyncio.run(engine.dispose())


@pytest.fixture
def stub_policy_client():
    return StubPolicyClient()


@pytest.fixture
def stub_assessment_client():
    return StubAssessmentClient()


@pytest.fixture
def client(engine, stub_policy_client, stub_assessment_client):
    async def override_session():
        async with AsyncSession(engine, expire_on_commit=False) as session:
            yield session

    app.dependency_overrides[get_session] = override_session
    app.dependency_overrides[get_policy_client] = lambda: stub_policy_client
    app.dependency_overrides[get_assessment_client] = lambda: stub_assessment_client
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c
    app.dependency_overrides.clear()
