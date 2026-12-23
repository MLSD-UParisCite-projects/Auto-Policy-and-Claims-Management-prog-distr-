import asyncio
import uuid
from datetime import date

import httpx
import pytest

from domain.triage import AssessmentSnapshot, triage_claim
from services.assessment_client import AssessmentClient


def _snap(**overrides) -> AssessmentSnapshot:
    base = {
        "assessmentId": "asm-001",
        "severity": "minor",
        "costMin": 200.0,
        "costMax": 450.0,
        "aiConsistent": True,
        "needsHumanReview": False,
        "fraudScore": 0.12,
        "fraudLevel": "LOW",
        "reasons": [],
        "summary": "Rayure légère sur pare-chocs avant.",
    }
    base.update(overrides)
    return AssessmentSnapshot.from_dict(base)


TRIAGE_CASES = [
    # (covered, reasons, payable, snapshot, unavailable, expected_action, expected_priority, expected_rule)
    (False, ["Contrat expiré"], 400.0, _snap(), False, "auto_reject", "NORMAL", "coverage_not_covered"),
    (True, [], 450.0, _snap(fraudScore=0.12), False, "auto_approve", "NORMAL", "stp_auto_approve"),
    (True, [], 500.0, _snap(fraudScore=0.29), False, "auto_approve", "NORMAL", "stp_auto_approve"),
    (True, [], 500.01, _snap(fraudScore=0.10), False, "auto_review", "NORMAL", "standard_review"),
    (True, [], 300.0, _snap(fraudScore=0.30), False, "auto_review", "NORMAL", "standard_review"),
    (True, [], 300.0, _snap(aiConsistent=False), False, "auto_review", "NORMAL", "standard_review"),
    (True, [], 300.0, _snap(needsHumanReview=True), False, "auto_review", "NORMAL", "standard_review"),
    (True, [], 300.0, _snap(fraudScore=None), False, "auto_review", "NORMAL", "standard_review"),
    (True, [], 800.0, _snap(fraudScore=0.70), False, "auto_review", "HIGH", "high_priority_review"),
    (True, [], 400.0, _snap(fraudScore=0.10, severity="severe"), False, "auto_review", "HIGH", "high_priority_review"),
    (True, [], 400.0, None, False, "auto_review", "NORMAL", "standard_review"),
    (True, [], 400.0, None, True, "auto_review", "NORMAL", "assessment_unavailable_fallback"),
]


@pytest.mark.parametrize(
    "covered,reasons,payable,snapshot,unavailable,expected_action,expected_priority,expected_rule",
    TRIAGE_CASES,
)
def test_triage_rules_table_driven(
    covered, reasons, payable, snapshot, unavailable, expected_action, expected_priority, expected_rule
):
    outcome = triage_claim(
        covered=covered,
        coverage_reasons=reasons,
        payable_amount=payable,
        assessment=snapshot,
        assessment_unavailable=unavailable,
    )
    assert outcome.action == expected_action
    assert outcome.priority == expected_priority
    assert outcome.rule == expected_rule
    assert f"[rule:{expected_rule}]" in outcome.reason
    if not covered:
        assert outcome.approved_amount == 0.0
    else:
        assert outcome.approved_amount == round(payable, 2)


def test_stp_claim_is_auto_approved_in_one_request_and_updates_stats(client, stub_assessment_client):
    stub_assessment_client.assessments["asm-stp-1"] = {
        "assessmentId": "asm-stp-1",
        "severity": "minor",
        "costMin": 300.0,
        "costMax": 500.0,
        "aiConsistent": True,
        "needsHumanReview": False,
        "fraudScore": 0.14,
        "fraudLevel": "LOW",
        "reasons": [],
        "summary": "Bris de rétroviseur droit cohérent.",
    }

    # claimedAmount 700 - deductible 300 = payableAmount 400 <= 500 -> STP APPROVED!
    resp = client.post(
        "/claims",
        json={
            "policyId": "POL-2026-001",
            "incidentDate": date.today().isoformat(),
            "description": "Rétroviseur droit cassé en stationnement.",
            "claimedAmount": 700.0,
            "atFault": False,
            "assessmentId": "asm-stp-1",
        },
        headers={"Idempotency-Key": str(uuid.uuid4())},
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["status"] == "APPROVED"
    assert body["priority"] == "NORMAL"
    assert body["approvedAmount"] == 400.0
    assert body["assessment"]["assessmentId"] == "asm-stp-1"
    assert body["timeline"][-1]["actor"] == "system"
    assert body["timeline"][-1]["action"] == "auto_approve"
    assert "[rule:stp_auto_approve]" in body["timeline"][-1]["reason"]

    # Stats endpoint reflects the STP auto-approval
    stats = client.get("/claims/stats").json()
    assert stats["stpRate"] > 0


def test_high_risk_assessment_sets_high_priority_review(client, stub_assessment_client):
    stub_assessment_client.assessments["asm-fraud-1"] = {
        "assessmentId": "asm-fraud-1",
        "severity": "severe",
        "costMin": 4000.0,
        "costMax": 6000.0,
        "aiConsistent": False,
        "needsHumanReview": True,
        "fraudScore": 0.82,
        "fraudLevel": "HIGH",
        "reasons": ["Incohérence entre photos et déclaration"],
        "summary": "Dégâts avant importants non cohérents.",
    }

    resp = client.post(
        "/claims",
        json={
            "policyId": "POL-2026-001",
            "incidentDate": date.today().isoformat(),
            "description": "Collision arrière légère dans un parking.",
            "claimedAmount": 5000.0,
            "atFault": True,
            "assessmentId": "asm-fraud-1",
        },
        headers={"Idempotency-Key": str(uuid.uuid4())},
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["status"] == "UNDER_REVIEW"
    assert body["priority"] == "HIGH"
    assert "[rule:high_priority_review]" in body["timeline"][-1]["reason"]


def test_assessment_service_down_degrades_gracefully_to_under_review(client, stub_assessment_client):
    stub_assessment_client.unavailable = True

    resp = client.post(
        "/claims",
        json={
            "policyId": "POL-2026-001",
            "incidentDate": date.today().isoformat(),
            "description": "Choc aile avant gauche sur parking souterrain.",
            "claimedAmount": 600.0,
            "atFault": False,
            "assessmentId": "asm-down-1",
        },
        headers={"Idempotency-Key": str(uuid.uuid4())},
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["status"] == "UNDER_REVIEW"
    assert body["priority"] == "NORMAL"
    assert body["assessment"] is None
    assert "[rule:assessment_unavailable_fallback]" in body["timeline"][-1]["reason"]


def test_assessment_client_retries_once_then_falls_back():
    attempts = 0

    def failing_handler(_request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        raise httpx.ConnectError("assessment-service down")

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(failing_handler)) as http:
            ac = AssessmentClient("http://assessment-service:8082", http_client=http, timeout=0.5, retries=1)
            data, unavailable = await ac.fetch_assessment("asm-123")
            assert data is None
            assert unavailable is True
            assert attempts == 2

    asyncio.run(run())
