import asyncio
import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import pool
from sqlalchemy.ext.asyncio import create_async_engine
from sqlmodel import SQLModel
from sqlmodel.ext.asyncio.session import AsyncSession

os.environ.setdefault("GRPC_ENABLED", "false")
os.environ.setdefault("EVENTS_ENABLED", "false")

import db.models  # noqa: F401
from db.session import get_session
from main import app
from scripts.seed import seed


@pytest.fixture
def engine(tmp_path):
    url = os.getenv("TEST_DATABASE_URL") or f"sqlite+aiosqlite:///{tmp_path / 'test.db'}"
    engine = create_async_engine(url, poolclass=pool.NullPool)

    async def reset():
        async with engine.begin() as conn:
            await conn.run_sync(SQLModel.metadata.drop_all)
            await conn.run_sync(SQLModel.metadata.create_all)
        async with AsyncSession(engine, expire_on_commit=False) as session:
            await seed(session)

    asyncio.run(reset())
    yield engine
    asyncio.run(engine.dispose())


@pytest.fixture
def client(engine):
    async def override_session():
        async with AsyncSession(engine, expire_on_commit=False) as session:
            yield session

    app.dependency_overrides[get_session] = override_session
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c
    app.dependency_overrides.clear()
