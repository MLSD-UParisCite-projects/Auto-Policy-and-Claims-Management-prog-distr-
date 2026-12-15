import asyncio
import io
import os
import tempfile

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import pool
from sqlalchemy.ext.asyncio import create_async_engine
from sqlmodel import SQLModel
from sqlmodel.ext.asyncio.session import AsyncSession

os.environ.setdefault("PHOTOS_DIR", tempfile.mkdtemp(prefix="photos-"))

import db.models  # noqa: E402,F401
from db.session import get_session  # noqa: E402
from main import app  # noqa: E402
from storage.photos import PhotoStore  # noqa: E402


def make_image(fmt: str = "JPEG", size=(800, 600), color=(180, 40, 40), mode: str = "RGB", **save) -> bytes:
    out = io.BytesIO()
    Image.new(mode, size, color).save(out, format=fmt, **save)
    return out.getvalue()


@pytest.fixture
def engine(tmp_path):
    url = os.getenv("TEST_DATABASE_URL") or f"sqlite+aiosqlite:///{tmp_path / 'test.db'}"
    engine = create_async_engine(url, poolclass=pool.NullPool)

    async def reset():
        async with engine.begin() as conn:
            await conn.run_sync(SQLModel.metadata.drop_all)
            await conn.run_sync(SQLModel.metadata.create_all)

    asyncio.run(reset())
    yield engine
    asyncio.run(engine.dispose())


@pytest.fixture
def client(engine, tmp_path):
    async def override_session():
        async with AsyncSession(engine, expire_on_commit=False) as session:
            yield session

    app.dependency_overrides[get_session] = override_session
    with TestClient(app, raise_server_exceptions=False) as c:
        app.state.photo_store = PhotoStore(tmp_path / "photos")
        app.state.photo_store.ensure_ready()
        yield c
    app.dependency_overrides.clear()
