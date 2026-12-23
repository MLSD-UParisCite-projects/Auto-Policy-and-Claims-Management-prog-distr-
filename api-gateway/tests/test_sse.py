import asyncio
import json

import fakeredis.aioredis
from fastapi.testclient import TestClient

from auth.users import UserInfo
from core.errors import PROBLEM_JSON
from core.settings import get_settings
from main import app
from routes.events_routes import stream_claim_events


def _cloudevent(event_id: str, event_type: str, claim_id: str, client_id: str, to_status: str) -> str:
    return json.dumps(
        {
            "specversion": "1.0",
            "id": event_id,
            "source": "claim-service",
            "type": event_type,
            "time": "2026-12-23T13:30:00Z",
            "subject": claim_id,
            "datacontenttype": "application/json",
            "data": {
                "claimId": claim_id,
                "policyId": "POL-2026-001",
                "clientId": client_id,
                "from": "UNDER_REVIEW",
                "to": to_status,
                "atFault": False,
                "approvedAmount": 900.0,
            },
        }
    )


def test_sse_stream_requires_authentication(monkeypatch):
    monkeypatch.setenv("REDIS_ENABLED", "false")
    get_settings.cache_clear()
    with TestClient(app, raise_server_exceptions=False) as client:
        resp = client.get("/api/v1/events/stream")
    assert resp.status_code == 401
    assert resp.headers["content-type"].startswith(PROBLEM_JSON)
    get_settings.cache_clear()


def test_sse_filters_per_user_and_honours_last_event_id():
    async def run():
        redis = fakeredis.aioredis.FakeRedis(decode_responses=True)
        id1 = await redis.xadd(
            "claims.events",
            {"event": _cloudevent("ev-1", "com.autoinsure.claim.created", "CLM-1", "CLI-001", "SUBMITTED")},
        )
        await redis.xadd(
            "claims.events",
            {"event": _cloudevent("ev-2", "com.autoinsure.claim.status_changed", "CLM-2", "CLI-002", "APPROVED")},
        )
        id3 = await redis.xadd(
            "claims.events",
            {"event": _cloudevent("ev-3", "com.autoinsure.claim.status_changed", "CLM-1", "CLI-001", "APPROVED")},
        )

        # 1. Customer jean (CLI-001) receives ONLY CLI-001 events (ev-1 and ev-3, never ev-2)
        jean = UserInfo(sub="jean", name="Jean Dupont", role="customer", client_id="CLI-001")
        jean_chunks = []
        async for chunk in stream_claim_events(
            redis=redis,
            user=jean,
            stream="claims.events",
            last_event_id="0-0",
            block_ms=10,
            max_events=2,
        ):
            jean_chunks.append(chunk)

        assert len(jean_chunks) == 2
        assert f"id: {id1}\n" in jean_chunks[0]
        assert "event: claim.created\n" in jean_chunks[0]
        assert f"id: {id3}\n" in jean_chunks[1]
        assert "event: claim.status_changed\n" in jean_chunks[1]
        assert all("CLI-002" not in c for c in jean_chunks)

        # 2. Resuming with Last-Event-ID = id1 skips ev-1 and returns ONLY ev-3
        resumed = []
        async for chunk in stream_claim_events(
            redis=redis,
            user=jean,
            stream="claims.events",
            last_event_id=id1,
            block_ms=10,
            max_events=1,
        ):
            resumed.append(chunk)

        assert len(resumed) == 1
        assert f"id: {id3}\n" in resumed[0]
        assert '"APPROVED"' in resumed[0]

        # 3. Adjuster claire receives ALL 3 events (both CLI-001 and CLI-002)
        claire = UserInfo(sub="claire", name="Claire Moreau", role="adjuster")
        claire_chunks = []
        async for chunk in stream_claim_events(
            redis=redis,
            user=claire,
            stream="claims.events",
            last_event_id="0-0",
            block_ms=10,
            max_events=3,
        ):
            claire_chunks.append(chunk)

        assert len(claire_chunks) == 3
        assert any("CLI-002" in c for c in claire_chunks)
        await redis.aclose()

    asyncio.run(run())


def test_sse_emits_ping_heartbeat_when_idle():
    async def run():
        redis = fakeredis.aioredis.FakeRedis(decode_responses=True)
        jean = UserInfo(sub="jean", name="Jean Dupont", role="customer", client_id="CLI-001")
        chunks = []
        async for chunk in stream_claim_events(
            redis=redis,
            user=jean,
            stream="claims.events",
            last_event_id="$",
            block_ms=10,
            max_events=1,
        ):
            chunks.append(chunk)

        assert len(chunks) == 1
        assert chunks[0].startswith("event: ping\n")
        assert '"time":' in chunks[0]
        await redis.aclose()

    asyncio.run(run())
