import json
import logging
from dataclasses import dataclass
from enum import Enum
from typing import Any, Dict, Optional

from sqlalchemy.exc import IntegrityError
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from db.models import InboxEventRow, PolicyHistoryRow, PolicyRow, utcnow
from domain.bonus_malus import Responsibility, apply_claim
from domain.coverage import is_valid_identifier

CLAIM_STATUS_CHANGED = "com.autoinsure.claim.status_changed"

logger = logging.getLogger(__name__)


class Outcome(str, Enum):
    APPLIED = "applied"
    IGNORED = "ignored"
    DUPLICATE = "duplicate"
    POLICY_NOT_FOUND = "policy_not_found"
    INVALID = "invalid"


@dataclass(frozen=True)
class ClaimEvent:
    id: str
    type: str
    data: Dict[str, Any]

    @property
    def raises_malus(self) -> bool:
        return (
            self.type == CLAIM_STATUS_CHANGED and self.data.get("to") == "APPROVED" and self.data.get("atFault") is True
        )


def parse_event(raw: str) -> Optional[ClaimEvent]:
    try:
        payload = json.loads(raw)
    except (TypeError, ValueError):
        return None
    if not isinstance(payload, dict):
        return None
    event_id, event_type, data = payload.get("id"), payload.get("type"), payload.get("data", {})
    if not is_valid_identifier(event_id, 128) or not isinstance(event_type, str) or not isinstance(data, dict):
        return None
    return ClaimEvent(id=event_id, type=event_type, data=data)


async def handle_event(session: AsyncSession, raw: str) -> Outcome:
    event = parse_event(raw)
    if event is None:
        logger.warning("invalid event skipped")
        return Outcome.INVALID
    if not event.raises_malus:
        return Outcome.IGNORED

    policy_id = event.data.get("policyId")
    claim_id = event.data.get("claimId") if is_valid_identifier(event.data.get("claimId")) else None
    try:
        session.add(InboxEventRow(event_id=event.id, event_type=event.type))
        await session.flush()
    except IntegrityError:
        await session.rollback()
        logger.info("duplicate event skipped", extra={"event_id": event.id})
        return Outcome.DUPLICATE

    policy = None
    if is_valid_identifier(policy_id):
        result = await session.exec(select(PolicyRow).where(PolicyRow.policy_id == policy_id).with_for_update())
        policy = result.first()
    if policy is None:
        await session.commit()
        logger.warning("event for unknown policy", extra={"event_id": event.id, "policy_id": policy_id})
        return Outcome.POLICY_NOT_FOUND

    old = policy.bonus_malus
    new = apply_claim(old, Responsibility.FULL)
    policy.bonus_malus = new
    policy.version += 1
    policy.updated_at = utcnow()
    session.add(
        PolicyHistoryRow(
            policy_id=policy.policy_id,
            field="bonus_malus",
            old_value=f"{old:.2f}",
            new_value=f"{new:.2f}",
            reason=f"Sinistre responsable approuvé ({claim_id or 'inconnu'}) : majoration de 25 %.",
            claim_id=claim_id,
            event_id=event.id,
        )
    )
    await session.commit()
    logger.info(
        "bonus-malus updated", extra={"event_id": event.id, "policy_id": policy.policy_id, "old": old, "new": new}
    )
    return Outcome.APPLIED
