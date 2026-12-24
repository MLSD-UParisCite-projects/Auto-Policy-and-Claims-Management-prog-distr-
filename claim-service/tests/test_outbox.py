import asyncio
import json
import uuid
from datetime import date

import fakeredis.aioredis
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from db.models import OutboxRow
from events.outbox import CLAIM_CREATED, CLAIM_STATUS_CHANGED
from events.relay import OutboxRelay


class BrokenRedis:
    """Simule une panne de Redis pendant l'exécution du relais outbox."""

    async def xadd(self, *args, **kwargs):
        raise RedisConnectionError("Redis is down")


def _session_factory(engine):
    def factory():
        return AsyncSession(engine, expire_on_commit=False)

    return factory


def test_create_and_approve_claim_publishes_cloudevents_to_redis_stream(client, engine):
    payload = {
        "policyId": "POL-2026-001",
        "incidentDate": date.today().isoformat(),
        "description": "Choc latéral droit en sortant d'un stationnement.",
        "claimedAmount": 1500.0,
        "atFault": True,
    }
    created = client.post("/claims", json=payload, headers={"Idempotency-Key": str(uuid.uuid4())})
    assert created.status_code == 201
    claim_id = created.json()["claimId"]

    approved = client.post(
        f"/claims/{claim_id}/transitions",
        json={"action": "approve", "reason": "Constat validé"},
        headers={"X-User-Role": "adjuster", "X-User-Id": "claire"},
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "APPROVED"

    async def run():
        fake_redis = fakeredis.aioredis.FakeRedis(decode_responses=True)
        relay = OutboxRelay(redis=fake_redis, session_factory=_session_factory(engine), stream="claims.events")

        published = await relay.publish_batch()
        assert published == 3

        # Second pass publishes nothing (all rows marked published_at)
        assert await relay.publish_batch() == 0

        entries = await fake_redis.xrange("claims.events", "-", "+")
        assert len(entries) == 3

        events = [json.loads(fields["event"]) for _, fields in entries]
        assert [e["type"] for e in events] == [CLAIM_CREATED, CLAIM_STATUS_CHANGED, CLAIM_STATUS_CHANGED]

        # Verify CloudEvents 1.0 contract on the APPROVED event (consumed by policy-service bonus-malus)
        approved_event = events[2]
        assert approved_event["specversion"] == "1.0"
        assert approved_event["source"] == "claim-service"
        assert approved_event["subject"] == claim_id
        assert approved_event["datacontenttype"] == "application/json"
        assert approved_event["data"] == {
            "claimId": claim_id,
            "policyId": "POL-2026-001",
            "clientId": "CLI-001",
            "from": "UNDER_REVIEW",
            "to": "APPROVED",
            "atFault": True,
            "approvedAmount": 1200.0,
        }
        await fake_redis.aclose()

    asyncio.run(run())


def test_outbox_survives_redis_outage_and_publishes_after_recovery(client, engine):
    payload = {
        "policyId": "POL-2026-001",
        "incidentDate": date.today().isoformat(),
        "description": "Rayure profonde aile arrière gauche sur parking public.",
        "claimedAmount": 900.0,
        "atFault": False,
    }
    resp = client.post("/claims", json=payload, headers={"Idempotency-Key": str(uuid.uuid4())})
    assert resp.status_code == 201
    claim_id = resp.json()["claimId"]

    async def run():
        factory = _session_factory(engine)

        # 1. Redis is down -> relay fails safely without marking rows published
        broken_relay = OutboxRelay(redis=BrokenRedis(), session_factory=factory, stream="claims.events")
        assert await broken_relay.publish_batch() == 0

        async with factory() as session:
            pending = list((await session.exec(select(OutboxRow).where(OutboxRow.published_at.is_(None)))).all())
            assert len(pending) == 2

        # 2. Redis restarts / recovers -> relay flushes pending outbox rows to claims.events
        recovered_redis = fakeredis.aioredis.FakeRedis(decode_responses=True)
        good_relay = OutboxRelay(redis=recovered_redis, session_factory=factory, stream="claims.events")
        assert await good_relay.publish_batch() == 2

        async with factory() as session:
            still_pending = list((await session.exec(select(OutboxRow).where(OutboxRow.published_at.is_(None)))).all())
            assert still_pending == []

        entries = await recovered_redis.xrange("claims.events", "-", "+")
        assert len(entries) == 2
        assert all(json.loads(fields["event"])["subject"] == claim_id for _, fields in entries)
        await recovered_redis.aclose()

    asyncio.run(run())


def test_outbox_propagates_w3c_traceparent_extension():
    from datetime import date as _date

    from db.models import ClaimRow
    from events.outbox import build_outbox_row

    claim = ClaimRow(
        claim_id="CLM-2026-000099",
        policy_id="POL-2026-001",
        client_id="CLI-001",
        description="Test propagation traceparent CloudEvents.",
        claimed_amount=500.0,
        approved_amount=200.0,
        at_fault=False,
        status="APPROVED",
        incident_date=_date.today(),
        declaration_date=_date.today(),
    )
    tp = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"
    row = build_outbox_row(
        CLAIM_STATUS_CHANGED,
        claim,
        from_status="UNDER_REVIEW",
        to_status="APPROVED",
        traceparent=tp,
    )
    assert row.payload["traceparent"] == tp
