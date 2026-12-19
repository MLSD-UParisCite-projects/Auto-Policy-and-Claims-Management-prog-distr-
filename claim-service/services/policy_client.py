from typing import Any, Dict, Optional

import httpx
from fastapi import status

from core.errors import ProblemError
from core.settings import get_settings
from domain.state_machine import ClaimEvent, apply_system_transition


async def fetch_policy(policy_id: str) -> Optional[Dict[str, Any]]:
    """
    Appelle le microservice policy-service en asynchrone via HTTP GET /policies/{policy_id}.
    (Sera remplacé par un client gRPC CheckCoverage à l'étape 13.)
    """
    base_url = get_settings().policy_service_url
    url = f"{base_url}/policies/{policy_id}"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(url)
            if response.status_code == status.HTTP_404_NOT_FOUND:
                return None
            response.raise_for_status()
            return response.json()
    except httpx.RequestError as exc:
        raise ProblemError(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "policy-service-unavailable",
            f"Impossible de joindre le microservice policy-service ({base_url}) : {exc}",
        ) from exc
    except httpx.HTTPStatusError as exc:
        raise ProblemError(
            exc.response.status_code,
            "policy-service-error",
            f"Erreur retournée par policy-service : {exc.response.text}",
        ) from exc


def evaluate_claim_with_policy(claim: Any, policy_data: Dict[str, Any]) -> ClaimEvent:
    """
    Évalue un sinistre par rapport aux garanties du contrat récupéré depuis policy-service :
    - Vérifie que le statut de la police est ACTIVE.
    - Calcule le montant approuvé (approved_amount) après déduction de la franchise
      et application du plafond de garantie.
    - Fait évoluer le statut exclusivement via la machine à états (domain/state_machine.py).
    """
    policy_status = (policy_data.get("status") or "").upper()
    if policy_status != "ACTIVE":
        reason = f"La police '{claim.policy_id}' n'est pas active (statut actuel : {policy_status})."
        return apply_system_transition(claim, "auto_reject", reason=reason)

    deductible = float(policy_data.get("deductible") or 0.0)
    coverage_limit = float(policy_data.get("coverageLimit") or 0.0)

    net_amount = max(0.0, claim.claimed_amount - deductible)
    if coverage_limit > 0:
        net_amount = min(net_amount, coverage_limit)

    claim.approved_amount = round(net_amount, 2)
    return apply_system_transition(
        claim,
        "auto_review",
        reason="Police active vérifiée ; dossier transmis à l'instruction.",
    )
