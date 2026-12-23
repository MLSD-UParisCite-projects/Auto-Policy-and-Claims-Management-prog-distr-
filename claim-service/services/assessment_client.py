import logging
from typing import Any, Dict, Optional, Tuple

import httpx
from fastapi import Request

logger = logging.getLogger("claim-service")


class AssessmentClient:
    """Client HTTP asynchrone partagé vers assessment-service (timeout 2s, 1 retry, dégradation gracieuse)."""

    def __init__(
        self,
        base_url: str,
        http_client: httpx.AsyncClient,
        timeout: float = 2.0,
        retries: int = 1,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.http_client = http_client
        self.timeout = timeout
        self.retries = retries

    async def fetch_assessment(
        self,
        assessment_id: str,
        request_id: Optional[str] = None,
    ) -> Tuple[Optional[Dict[str, Any]], bool]:
        """
        Récupère le résumé d'une évaluation IA via GET /assessments/{id}.
        Retourne (assessment_dict, unavailable).
        En cas d'indisponibilité, retourne (None, True) sans jamais bloquer la déclaration client.
        """
        url = f"{self.base_url}/assessments/{assessment_id}"
        headers = {"X-User-Role": "admin"}
        if request_id:
            headers["X-Request-ID"] = request_id

        attempts = self.retries + 1
        for attempt in range(1, attempts + 1):
            try:
                resp = await self.http_client.get(url, headers=headers, timeout=self.timeout)
                if resp.status_code == 200:
                    return resp.json(), False
                if resp.status_code == 404:
                    logger.warning("assessment_not_found", extra={"assessment_id": assessment_id})
                    return None, False
                if resp.status_code >= 500 and attempt < attempts:
                    continue
                logger.warning(
                    "assessment_service_error",
                    extra={"assessment_id": assessment_id, "status": resp.status_code},
                )
                return None, True
            except httpx.RequestError as exc:
                if attempt < attempts:
                    continue
                logger.warning(
                    "assessment_service_unavailable",
                    extra={"assessment_id": assessment_id, "error": str(exc)},
                )
                return None, True
        return None, True


def get_assessment_client(request: Request) -> AssessmentClient:
    return request.app.state.assessment_client
