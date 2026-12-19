import asyncio
from datetime import date, timedelta

from sqlmodel.ext.asyncio.session import AsyncSession

from controllers import claim_controller
from core.errors import PROBLEM_JSON
from core.idempotency import purge_expired_keys
from db.models import IdempotencyKeyRow, utcnow

ACTIVE_POLICY = {
    "policyId": "POL-2026-001",
    "clientId": "CLI-001",
    "status": "ACTIVE",
    "deductible": 300.0,
    "coverageLimit": 25000.0,
}


def _payload(**overrides):
    data = {
        "policyId": "POL-2026-001",
        "incidentDate": date.today().isoformat(),
        "description": "Impact pare-chocs arrière à un feu rouge.",
        "claimedAmount": 1100.0,
        "atFault": False,
    }
    data.update(overrides)
    return data


def test_missing_idempotency_key_returns_400_problem_json(client, monkeypatch):
    async def fetch(_pid: str):
        return ACTIVE_POLICY

    monkeypatch.setattr(claim_controller, "fetch_policy", fetch)
    resp = client.post("/claims", json=_payload())
    assert resp.status_code == 400
    assert resp.headers["content-type"].startswith(PROBLEM_JSON)
    assert resp.json()["type"] == "https://autoinsure.dev/problems/missing-idempotency-key"


def test_same_post_twice_creates_one_claim_and_returns_identical_responses(client, monkeypatch):
    calls = 0

    async def counting_fetch(_pid: str):
        nonlocal calls
        calls += 1
        return ACTIVE_POLICY

    monkeypatch.setattr(claim_controller, "fetch_policy", counting_fetch)

    headers = {"Idempotency-Key": "idem-double-click-001"}
    r1 = client.post("/claims", json=_payload(), headers=headers)
    r2 = client.post("/claims", json=_payload(), headers=headers)

    assert r1.status_code == 201
    assert r2.status_code == 201
    assert r1.json() == r2.json()
    assert calls == 1

    # Only 2 seeded claims + 1 newly created claim = 3 total
    all_claims = client.get("/claims").json()
    assert len(all_claims) == 3


def test_same_key_with_equivalent_snake_case_payload_replays_response(client, monkeypatch):
    async def fetch(_pid: str):
        return ACTIVE_POLICY

    monkeypatch.setattr(claim_controller, "fetch_policy", fetch)

    headers = {"Idempotency-Key": "idem-canonical-002"}
    r1 = client.post("/claims", json=_payload(), headers=headers)
    snake_payload = {
        "policy_id": "POL-2026-001",
        "incident_date": date.today().isoformat(),
        "description": "Impact pare-chocs arrière à un feu rouge.",
        "claimed_amount": 1100.0,
        "at_fault": False,
    }
    r2 = client.post("/claims", json=snake_payload, headers=headers)

    assert r1.status_code == 201
    assert r2.status_code == 201
    assert r1.json() == r2.json()


def test_reusing_idempotency_key_with_different_body_returns_422(client, monkeypatch):
    async def fetch(_pid: str):
        return ACTIVE_POLICY

    monkeypatch.setattr(claim_controller, "fetch_policy", fetch)

    headers = {"Idempotency-Key": "idem-reused-003"}
    r1 = client.post("/claims", json=_payload(claimedAmount=1100.0), headers=headers)
    assert r1.status_code == 201

    r2 = client.post("/claims", json=_payload(claimedAmount=2500.0), headers=headers)
    assert r2.status_code == 422
    assert resp_ct(r2)
    assert r2.json()["type"] == "https://autoinsure.dev/problems/idempotency-key-reused"


def test_distinct_keys_generate_sequential_six_digit_server_ids(client, monkeypatch):
    async def fetch(_pid: str):
        return ACTIVE_POLICY

    monkeypatch.setattr(claim_controller, "fetch_policy", fetch)

    year = date.today().year
    r1 = client.post("/claims", json=_payload(), headers={"Idempotency-Key": "idem-seq-1"})
    r2 = client.post("/claims", json=_payload(), headers={"Idempotency-Key": "idem-seq-2"})

    assert r1.status_code == 201
    assert r2.status_code == 201
    assert r1.json()["claimId"] == f"CLM-{year}-000001"
    assert r2.json()["claimId"] == f"CLM-{year}-000002"


def test_purge_expired_idempotency_keys(engine):
    async def run():
        async with AsyncSession(engine, expire_on_commit=False) as session:
            session.add(
                IdempotencyKeyRow(
                    key="old-key",
                    request_hash="a" * 64,
                    status_code=201,
                    response_json={"claimId": "CLM-2026-000001"},
                    created_at=utcnow() - timedelta(hours=25),
                )
            )
            session.add(
                IdempotencyKeyRow(
                    key="fresh-key",
                    request_hash="b" * 64,
                    status_code=201,
                    response_json={"claimId": "CLM-2026-000002"},
                    created_at=utcnow() - timedelta(hours=1),
                )
            )
            await session.commit()

            deleted = await purge_expired_keys(session, ttl_hours=24)
            assert deleted == 1
            assert await session.get(IdempotencyKeyRow, "old-key") is None
            assert await session.get(IdempotencyKeyRow, "fresh-key") is not None

    asyncio.run(run())


def resp_ct(resp) -> bool:
    return resp.headers["content-type"].startswith(PROBLEM_JSON)
