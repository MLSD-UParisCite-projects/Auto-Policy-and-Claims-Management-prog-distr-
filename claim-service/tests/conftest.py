import pytest
from fastapi.testclient import TestClient

from controllers import claim_controller
from main import app


@pytest.fixture(autouse=True)
def reset_claims_db():
    claim_controller.claims_db.clear()
    claim_controller.claims_db.update(claim_controller._seed_claims())
    yield


@pytest.fixture
def client():
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c
