import asyncio
import json
import logging
from typing import Any, Dict

import httpx
from fastapi import APIRouter, Depends, Request
from redis.exceptions import RedisError

from auth.jwt_auth import require_roles
from auth.users import UserInfo
from core.errors import ProblemError, problem_responses
from core.settings import get_settings
from schemas.gateway_schemas import ClaimStatsResponse, DashboardKpisResponse, PolicyStatsResponse

router = APIRouter(prefix="/api/v1/dashboard", tags=["Dashboard"])

logger = logging.getLogger("api-gateway")

KPI_CACHE_KEY = "dashboard:kpis"
KPI_CACHE_TTL_SEC = 30


async def _fetch_json(client: httpx.AsyncClient, url: str, headers: Dict[str, str], label: str) -> Dict[str, Any]:
    try:
        resp = await client.request("GET", url, headers=headers)
    except httpx.RequestError as exc:
        raise ProblemError(503, "upstream-unavailable", f"Service {label} injoignable ({url}).") from exc
    if resp.status_code != 200:
        raise ProblemError(
            502,
            "upstream-error",
            f"Erreur retournée par {label} ({resp.status_code}).",
        )
    return resp.json()


@router.get(
    "/kpis",
    response_model=DashboardKpisResponse,
    responses=problem_responses(401, 403, 502, 503),
    summary="KPIs agrégés du portefeuille (appels parallèles policy + claim, cache Redis 30s)",
)
async def get_dashboard_kpis(
    request: Request,
    user: UserInfo = Depends(require_roles("admin", "adjuster")),
) -> DashboardKpisResponse:
    redis = getattr(request.app.state, "redis", None)
    if redis is not None:
        try:
            cached = await redis.get(KPI_CACHE_KEY)
            if cached:
                return DashboardKpisResponse.model_validate(json.loads(cached))
        except RedisError as exc:
            logger.warning("kpi_cache_read_failed", extra={"error": str(exc)})

    settings = get_settings()
    client: httpx.AsyncClient = request.app.state.http_client
    headers = {
        "X-Request-ID": getattr(request.state, "request_id", "-"),
        "X-User-Id": user.sub,
        "X-User-Role": user.role,
    }

    policy_raw, claim_raw = await asyncio.gather(
        _fetch_json(client, f"{settings.policy_url}/policies/stats", headers, "policy-service"),
        _fetch_json(client, f"{settings.claim_url}/claims/stats", headers, "claim-service"),
    )

    policy_stats = PolicyStatsResponse.model_validate(policy_raw)
    claim_stats = ClaimStatsResponse.model_validate(claim_raw)

    loss_ratio = (
        round(claim_stats.approved_total / policy_stats.premiums_total, 4) if policy_stats.premiums_total > 0 else 0.0
    )
    result = DashboardKpisResponse(policies=policy_stats, claims=claim_stats, loss_ratio=loss_ratio)

    if redis is not None:
        try:
            payload = json.dumps(result.model_dump(mode="json", by_alias=True))
            await redis.set(KPI_CACHE_KEY, payload, ex=KPI_CACHE_TTL_SEC)
        except RedisError as exc:
            logger.warning("kpi_cache_write_failed", extra={"error": str(exc)})

    return result
