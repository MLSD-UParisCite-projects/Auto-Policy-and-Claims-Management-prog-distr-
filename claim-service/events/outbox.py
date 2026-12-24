import uuid
from typing import Dict, Optional

from opentelemetry.propagate import inject

from db.models import ClaimRow, OutboxRow, utcnow

CLAIM_CREATED = "com.autoinsure.claim.created"
CLAIM_STATUS_CHANGED = "com.autoinsure.claim.status_changed"


def current_traceparent() -> Optional[str]:
    """Extrait le header W3C traceparent du span OpenTelemetry actif, s'il existe."""
    carrier: Dict[str, str] = {}
    inject(carrier)
    return carrier.get("traceparent")


def build_outbox_row(
    event_type: str,
    claim: ClaimRow,
    from_status: Optional[str],
    to_status: str,
    traceparent: Optional[str] = None,
) -> OutboxRow:
    """Construit une ligne OutboxRow contenant un événement CloudEvents 1.0 (+ extension W3C traceparent)."""
    event_id = str(uuid.uuid4())
    now = utcnow()
    envelope = {
        "specversion": "1.0",
        "id": event_id,
        "source": "claim-service",
        "type": event_type,
        "time": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "subject": claim.claim_id,
        "datacontenttype": "application/json",
        "data": {
            "claimId": claim.claim_id,
            "policyId": claim.policy_id,
            "clientId": claim.client_id,
            "from": from_status,
            "to": to_status,
            "atFault": claim.at_fault,
            "approvedAmount": claim.approved_amount,
        },
    }
    resolved_traceparent = traceparent or current_traceparent()
    if resolved_traceparent:
        envelope["traceparent"] = resolved_traceparent

    return OutboxRow(
        id=event_id,
        type=event_type,
        subject=claim.claim_id,
        payload=envelope,
        created_at=now,
    )
