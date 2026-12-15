import asyncio
import json
import uuid

import pytest
from fakeredis import FakeAsyncRedis
from redis.asyncio import Redis
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from db.models import InboxEventRow, PolicyHistoryRow, PolicyRow
from events.consumer import ClaimEventsConsumer
from events.handlers import Outcome, handle_event, parse_event

STREAM, GROUP = "claims.events", "policy-service"


def claim_event(
    event_id=None, policy_id="POL-2026-001", to="APPROVED", at_fault=True, type_="com.autoinsure.claim.status_changed"
):
    return json.dumps(
        {
            "specversion": "1.0",
            "id": event_id or str(uuid.uuid4()),
            "source": "claim-service",
            "type": type_,
            "subject": "CLM-2026-0042",
            "data": {
                "claimId": "CLM-2026-0042",
                "policyId": policy_id,
                "clientId": "CLI-001",
                "from": "UNDER_REVIEW",
                "to": to,
                "atFault": at_fault,
                "approvedAmount": 1700.0,
            },
        }
    )


@pytest.fixture
def sessions(engine):
    return lambda: AsyncSession(engine, expire_on_commit=False)


@pytest.fixture
def handle(sessions):
    def run(raw):
        async def main():
            async with sessions() as session:
                return await handle_event(session, raw)

        return asyncio.run(main())

    return run


@pytest.fixture
def state(sessions):
    def read(policy_id="POL-2026-001"):
        async def main():
            async with sessions() as session:
                policy = await session.get(PolicyRow, policy_id)
                history = (await session.exec(select(PolicyHistoryRow))).all()
                inbox = (await session.exec(select(InboxEventRow))).all()
                return policy, list(history), list(inbox)

        return asyncio.run(main())

    return read


def test_approved_at_fault_claim_raises_crm(handle, state):
    assert handle(claim_event()) == Outcome.APPLIED
    policy, history, _ = state()
    assert policy.bonus_malus == 1.06
    assert policy.version == 2
    assert (history[0].old_value, history[0].new_value, history[0].claim_id) == ("0.85", "1.06", "CLM-2026-0042")


def test_same_event_twice_changes_crm_once(handle, state):
    raw = claim_event("evt-1")
    assert handle(raw) == Outcome.APPLIED
    assert handle(raw) == Outcome.DUPLICATE
    policy, history, inbox = state()
    assert policy.bonus_malus == 1.06
    assert len(history) == 1
    assert len(inbox) == 1


def test_two_claims_apply_twice(handle, state):
    handle(claim_event())
    handle(claim_event())
    assert state()[0].bonus_malus == 1.32


def test_concurrent_duplicates_apply_once(sessions, state):
    raw = claim_event("evt-race")

    async def one():
        async with sessions() as session:
            return await handle_event(session, raw)

    async def main():
        return await asyncio.gather(one(), one())

    outcomes = asyncio.run(main())
    assert sorted(outcomes) == sorted([Outcome.APPLIED, Outcome.DUPLICATE])
    assert state()[0].bonus_malus == 1.06


@pytest.mark.parametrize(
    "raw",
    [
        claim_event(to="REJECTED"),
        claim_event(at_fault=False),
        claim_event(type_="com.autoinsure.claim.created"),
    ],
)
def test_other_events_are_ignored(handle, state, raw):
    assert handle(raw) == Outcome.IGNORED
    policy, history, inbox = state()
    assert policy.bonus_malus == 0.85
    assert history == [] and inbox == []


@pytest.mark.parametrize(
    "raw", [None, "not json", "[]", json.dumps({"type": "x"}), json.dumps({"id": "e", "type": "x", "data": []})]
)
def test_invalid_events(handle, raw):
    assert parse_event(raw) is None
    assert handle(raw) == Outcome.INVALID


def test_unknown_policy_is_recorded_once(handle, state):
    raw = claim_event("evt-ghost", policy_id="POL-GHOST")
    assert handle(raw) == Outcome.POLICY_NOT_FOUND
    assert handle(raw) == Outcome.DUPLICATE
    assert state()[0].bonus_malus == 0.85


def test_history_endpoint(client, handle):
    assert client.get("/policies/POL-2026-001/history").json() == []
    handle(claim_event())
    entries = client.get("/policies/POL-2026-001/history").json()
    assert entries[0]["field"] == "bonus_malus"
    assert (entries[0]["oldValue"], entries[0]["newValue"]) == ("0.85", "1.06")
    assert entries[0]["claimId"] == "CLM-2026-0042"
    assert "changedAt" in entries[0]
    response = client.get("/policies/POL-2026-001")
    assert response.headers["ETag"] == '"2"'
    assert response.json()["bonusMalus"] == 1.06


def test_history_of_unknown_policy(client):
    assert client.get("/policies/NOPE/history").status_code == 404


def run_with_redis(scenario):
    async def main():
        redis = FakeAsyncRedis(decode_responses=True)
        try:
            return await scenario(redis)
        finally:
            await redis.aclose()

    return asyncio.run(main())


def consumer_for(redis, sessions, name="pod-a", claim_idle_ms=60000):
    return ClaimEventsConsumer(redis, sessions, STREAM, GROUP, name, claim_idle_ms=claim_idle_ms, block_ms=10)


def test_consumer_acks_and_deduplicates_redelivered_event(sessions, state):
    async def scenario(redis):
        consumer = consumer_for(redis, sessions)
        await consumer.ensure_group()
        await consumer.ensure_group()
        raw = claim_event("evt-stream")
        await redis.xadd(STREAM, {"event": raw})
        await redis.xadd(STREAM, {"event": raw})
        acked = await consumer.poll()
        pending = await redis.xpending(STREAM, GROUP)
        return acked, pending["pending"]

    assert run_with_redis(scenario) == (2, 0)
    policy, history, _ = state()
    assert policy.bonus_malus == 1.06
    assert len(history) == 1


def test_failed_event_stays_pending_then_is_reclaimed(sessions, state):
    def broken():
        raise RuntimeError("database down")

    async def scenario(redis):
        failing = consumer_for(redis, broken, name="pod-a")
        await failing.ensure_group()
        await redis.xadd(STREAM, {"event": claim_event()})
        assert await failing.poll() == 0
        assert (await redis.xpending(STREAM, GROUP))["pending"] == 1
        healthy = consumer_for(redis, sessions, name="pod-b", claim_idle_ms=0)
        assert await healthy.reclaim() == 1
        return (await redis.xpending(STREAM, GROUP))["pending"]

    assert run_with_redis(scenario) == 0
    assert state()[0].bonus_malus == 1.06


def test_run_loop_processes_events(sessions, state):
    async def scenario(redis):
        consumer = consumer_for(redis, sessions)
        task = asyncio.create_task(consumer.run())
        await asyncio.sleep(0.05)
        await redis.xadd(STREAM, {"event": claim_event()})
        for _ in range(100):
            await asyncio.sleep(0.02)
            if not (await redis.xpending(STREAM, GROUP))["pending"] and await redis.xlen(STREAM):
                info = await redis.xinfo_groups(STREAM)
                if info[0]["last-delivered-id"] != "0-0":
                    break
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    run_with_redis(scenario)
    assert state()[0].bonus_malus == 1.06


def test_run_loop_survives_redis_outage(sessions):
    async def main():
        redis = Redis.from_url("redis://127.0.0.1:1/0", decode_responses=True)
        consumer = ClaimEventsConsumer(redis, sessions, STREAM, GROUP, "pod-a", retry_delay=0.01)
        task = asyncio.create_task(consumer.run())
        await asyncio.sleep(0.2)
        alive = not task.done()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        await redis.aclose()
        return alive

    assert asyncio.run(main())


def test_ensure_group_reraises_other_errors(sessions):
    async def scenario(redis):
        await redis.set(STREAM, "not a stream")
        with pytest.raises(Exception, match="WRONGTYPE"):
            await consumer_for(redis, sessions).ensure_group()

    run_with_redis(scenario)


def test_event_with_unsafe_ids_does_not_poison_the_stream(handle, state):
    assert parse_event(json.dumps({"id": "a\x00b", "type": "x", "data": {}})) is None
    assert parse_event(json.dumps({"id": "e" * 129, "type": "x", "data": {}})) is None
    raw = json.loads(claim_event("evt-nul", policy_id="POL\x00"))
    raw["data"]["claimId"] = "C" * 200
    assert handle(json.dumps(raw)) == Outcome.POLICY_NOT_FOUND
    raw = json.loads(claim_event("evt-long-claim"))
    raw["data"]["claimId"] = "C" * 200
    assert handle(json.dumps(raw)) == Outcome.APPLIED
    assert state()[1][0].claim_id is None
