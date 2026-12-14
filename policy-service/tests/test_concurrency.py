import asyncio

from sqlmodel.ext.asyncio.session import AsyncSession

from db.repository import PolicyRepository
from domain.etag import if_match_allows, make_etag

PROBLEM_JSON = "application/problem+json"
PATCH = "/policies/POL-2026-001/status?status=SUSPENDED"


def test_make_etag():
    assert make_etag(3) == '"3"'


def test_if_match_parsing():
    assert if_match_allows('"3"', 3)
    assert if_match_allows('W/"3"', 3)
    assert if_match_allows('"1", "3"', 3)
    assert if_match_allows("*", 3)
    assert not if_match_allows('"2"', 3)
    assert not if_match_allows('"33"', 3)


def test_get_returns_etag(client):
    r = client.get("/policies/POL-2026-001")
    assert r.headers["ETag"] == '"1"'


def test_create_returns_etag(client):
    r = client.post("/policies", json={"policyId": "POL-2026-009"})
    assert r.status_code == 201
    assert r.headers["ETag"] == '"1"'


def test_missing_if_match_is_428(client):
    r = client.patch(PATCH)
    assert r.status_code == 428
    assert r.headers["content-type"] == PROBLEM_JSON
    assert r.json()["type"].endswith("/if-match-required")
    assert r.headers["ETag"] == '"1"'
    assert client.get("/policies/POL-2026-001").json()["status"] == "ACTIVE"


def test_stale_if_match_is_412(client):
    r = client.patch(PATCH, headers={"If-Match": '"7"'})
    assert r.status_code == 412
    assert r.headers["content-type"] == PROBLEM_JSON
    assert r.json()["type"].endswith("/stale-policy")
    assert r.headers["ETag"] == '"1"'


def test_lost_update_is_prevented(client):
    etag = client.get("/policies/POL-2026-001").headers["ETag"]

    first = client.patch(PATCH, headers={"If-Match": etag})
    assert first.status_code == 200
    assert first.headers["ETag"] == '"2"'

    second = client.patch("/policies/POL-2026-001/status?status=EXPIRED", headers={"If-Match": etag})
    assert second.status_code == 412
    assert client.get("/policies/POL-2026-001").json()["status"] == "SUSPENDED"

    retry = client.patch("/policies/POL-2026-001/status?status=EXPIRED", headers={"If-Match": second.headers["ETag"]})
    assert retry.status_code == 200
    assert retry.json()["version"] == 3


def test_wildcard_if_match(client):
    r = client.patch(PATCH, headers={"If-Match": "*"})
    assert r.status_code == 200


def test_concurrent_updates_only_one_wins(engine):
    async def attempt(status):
        async with AsyncSession(engine, expire_on_commit=False) as session:
            return await PolicyRepository(session).update_if_version("POL-2026-001", 1, {"status": status})

    async def race():
        return await asyncio.gather(attempt("SUSPENDED"), attempt("EXPIRED"))

    results = asyncio.run(race())
    winners = [r for r in results if r is not None]
    assert len(winners) == 1
    assert winners[0].version == 2
