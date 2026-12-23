import json
from typing import Any, Dict, List, Optional

import httpx
from fastapi import APIRouter, Depends, Request, Response

from auth.jwt_auth import require_roles
from auth.users import UserInfo
from core.errors import ProblemError, problem_responses
from core.settings import get_settings
from schemas.gateway_schemas import (
    AssessmentSummaryResponse,
    ClaimResponse,
    PolicyHistoryEntryResponse,
    PolicyPageResponse,
    PolicyResponse,
    QuoteResponse,
)

router = APIRouter(prefix="/api/v1")

_HOP_BY_HOP = frozenset(
    {
        "host",
        "content-length",
        "connection",
        "keep-alive",
        "proxy-authenticate",
        "proxy-authorization",
        "te",
        "trailers",
        "transfer-encoding",
        "upgrade",
        "cookie",
        "x-user-id",
        "x-user-role",
        "x-client-id",
    }
)


def _upstream_headers(request: Request, user: UserInfo) -> Dict[str, str]:
    headers = {k: v for k, v in request.headers.items() if k.lower() not in _HOP_BY_HOP}
    request_id = getattr(request.state, "request_id", None)
    if request_id:
        headers["X-Request-ID"] = request_id
    headers["X-User-Id"] = user.sub
    headers["X-User-Role"] = user.role
    if user.client_id:
        headers["X-Client-Id"] = user.client_id
    return headers


def _response_headers(resp: httpx.Response) -> Dict[str, str]:
    excluded = {"content-length", "transfer-encoding", "connection", "content-encoding"}
    return {k: v for k, v in resp.headers.items() if k.lower() not in excluded}


async def _send_upstream(
    request: Request,
    base_url: str,
    path: str,
    user: UserInfo,
    params_override: Optional[Dict[str, Any]] = None,
    method_override: Optional[str] = None,
) -> httpx.Response:
    client: httpx.AsyncClient = request.app.state.http_client
    method = method_override or request.method
    params = {} if method_override else dict(request.query_params)
    if params_override:
        params.update(params_override)
    body = b"" if method_override == "GET" else await request.body()
    headers = _upstream_headers(request, user)
    try:
        return await client.request(
            method=method,
            url=f"{base_url}{path}",
            params=params,
            content=body,
            headers=headers,
        )
    except httpx.RequestError as exc:
        raise ProblemError(
            503,
            "upstream-unavailable",
            f"Le service interne cible ({base_url}) est momentanément indisponible.",
        ) from exc


async def forward_request(
    request: Request,
    base_url: str,
    path: str,
    user: UserInfo,
    params_override: Optional[Dict[str, Any]] = None,
) -> Response:
    resp = await _send_upstream(request, base_url, path, user, params_override=params_override)
    return Response(
        content=resp.content,
        status_code=resp.status_code,
        headers=_response_headers(resp),
        media_type=resp.headers.get("content-type"),
    )


# ==============================================================================
# POLICIES & QUOTES -> policy-service
# ==============================================================================


@router.get(
    "/policies",
    tags=["Policies"],
    response_model=PolicyPageResponse,
    responses=problem_responses(401, 403, 503),
    summary="Lister les polices (filtré automatiquement sur le clientId pour un customer)",
)
async def list_policies(
    request: Request,
    user: UserInfo = Depends(require_roles("customer", "adjuster", "admin")),
) -> Response:
    override = {"clientId": user.client_id} if user.role == "customer" and user.client_id else None
    return await forward_request(request, get_settings().policy_url, "/policies", user, params_override=override)


@router.get(
    "/policies/{policy_id}",
    tags=["Policies"],
    response_model=PolicyResponse,
    responses=problem_responses(401, 403, 404, 503),
    summary="Récupérer une police par son ID",
)
async def get_policy(
    policy_id: str,
    request: Request,
    user: UserInfo = Depends(require_roles("customer", "adjuster", "admin")),
) -> Response:
    resp = await _send_upstream(request, get_settings().policy_url, f"/policies/{policy_id}", user)
    if resp.status_code == 200 and user.role == "customer":
        data = resp.json()
        if data.get("clientId") != user.client_id:
            raise ProblemError(404, "policy-not-found", f"Police d'assurance '{policy_id}' introuvable.")
    return Response(
        content=resp.content,
        status_code=resp.status_code,
        headers=_response_headers(resp),
        media_type=resp.headers.get("content-type"),
    )


@router.get(
    "/policies/{policy_id}/history",
    tags=["Policies"],
    response_model=List[PolicyHistoryEntryResponse],
    responses=problem_responses(401, 403, 404, 503),
    summary="Consulter l'historique bonus-malus d'une police",
)
async def get_policy_history(
    policy_id: str,
    request: Request,
    user: UserInfo = Depends(require_roles("customer", "adjuster", "admin")),
) -> Response:
    if user.role == "customer":
        policy_resp = await _send_upstream(
            request, get_settings().policy_url, f"/policies/{policy_id}", user, method_override="GET"
        )
        if policy_resp.status_code != 200 or policy_resp.json().get("clientId") != user.client_id:
            raise ProblemError(404, "policy-not-found", f"Police d'assurance '{policy_id}' introuvable.")
    return await forward_request(request, get_settings().policy_url, f"/policies/{policy_id}/history", user)


@router.post(
    "/policies",
    status_code=201,
    tags=["Policies"],
    response_model=PolicyResponse,
    responses=problem_responses(401, 403, 409, 422, 503),
    summary="Créer une police (admin uniquement)",
)
async def create_policy(
    request: Request,
    user: UserInfo = Depends(require_roles("admin")),
) -> Response:
    return await forward_request(request, get_settings().policy_url, "/policies", user)


@router.put(
    "/policies/{policy_id}",
    tags=["Policies"],
    response_model=PolicyResponse,
    responses=problem_responses(401, 403, 404, 412, 422, 428, 503),
    summary="Mettre à jour une police (admin uniquement, If-Match requis)",
)
async def update_policy(
    policy_id: str,
    request: Request,
    user: UserInfo = Depends(require_roles("admin")),
) -> Response:
    return await forward_request(request, get_settings().policy_url, f"/policies/{policy_id}", user)


@router.patch(
    "/policies/{policy_id}/status",
    tags=["Policies"],
    response_model=PolicyResponse,
    responses=problem_responses(401, 403, 404, 412, 422, 428, 503),
    summary="Changer le statut d'une police (admin uniquement, If-Match requis)",
)
async def patch_policy_status(
    policy_id: str,
    request: Request,
    user: UserInfo = Depends(require_roles("admin")),
) -> Response:
    return await forward_request(request, get_settings().policy_url, f"/policies/{policy_id}/status", user)


@router.delete(
    "/policies/{policy_id}",
    status_code=204,
    tags=["Policies"],
    responses=problem_responses(401, 403, 404, 503),
    summary="Supprimer une police (admin uniquement)",
)
async def delete_policy(
    policy_id: str,
    request: Request,
    user: UserInfo = Depends(require_roles("admin")),
) -> Response:
    return await forward_request(request, get_settings().policy_url, f"/policies/{policy_id}", user)


@router.post(
    "/quotes",
    tags=["Quotes"],
    response_model=QuoteResponse,
    responses=problem_responses(401, 422, 503),
    summary="Simuler un devis d'assurance auto",
)
async def create_quote(
    request: Request,
    user: UserInfo = Depends(require_roles("customer", "adjuster", "admin")),
) -> Response:
    return await forward_request(request, get_settings().policy_url, "/quotes", user)


# ==============================================================================
# ASSESSMENTS -> assessment-service
# ==============================================================================


@router.post(
    "/assessments",
    status_code=201,
    tags=["Assessments"],
    response_model=AssessmentSummaryResponse,
    responses=problem_responses(401, 403, 422, 503),
    summary="Soumettre des photos pour pré-évaluation IA (customer uniquement)",
)
async def create_assessment(
    request: Request,
    user: UserInfo = Depends(require_roles("customer")),
) -> Response:
    return await forward_request(request, get_settings().assessment_url, "/assessments", user)


@router.get(
    "/assessments/{assessment_id}",
    tags=["Assessments"],
    response_model=AssessmentSummaryResponse,
    responses=problem_responses(401, 403, 404, 503),
    summary="Récupérer une évaluation IA par son ID",
)
async def get_assessment(
    assessment_id: str,
    request: Request,
    user: UserInfo = Depends(require_roles("customer", "adjuster", "admin")),
) -> Response:
    return await forward_request(request, get_settings().assessment_url, f"/assessments/{assessment_id}", user)


@router.get(
    "/assessments/{assessment_id}/photos/{photo_n}",
    tags=["Assessments"],
    responses=problem_responses(401, 403, 404, 503),
    summary="Télécharger une photo d'un sinistre",
)
async def get_assessment_photo(
    assessment_id: str,
    photo_n: int,
    request: Request,
    user: UserInfo = Depends(require_roles("customer", "adjuster", "admin")),
) -> Response:
    return await forward_request(
        request, get_settings().assessment_url, f"/assessments/{assessment_id}/photos/{photo_n}", user
    )


# ==============================================================================
# CLAIMS -> claim-service
# ==============================================================================


@router.get(
    "/claims",
    tags=["Claims"],
    response_model=List[ClaimResponse],
    responses=problem_responses(401, 403, 503),
    summary="Lister les sinistres (client : les siens ; adjuster/admin : tous)",
)
async def list_claims(
    request: Request,
    user: UserInfo = Depends(require_roles("customer", "adjuster", "admin")),
) -> Response:
    resp = await _send_upstream(request, get_settings().claim_url, "/claims", user)
    if resp.status_code == 200 and user.role == "customer":
        items = resp.json()
        if isinstance(items, list):
            scoped = [c for c in items if c.get("clientId") == user.client_id]
            return Response(
                content=json.dumps(scoped, ensure_ascii=False).encode("utf-8"),
                status_code=200,
                headers=_response_headers(resp),
                media_type="application/json",
            )
    return Response(
        content=resp.content,
        status_code=resp.status_code,
        headers=_response_headers(resp),
        media_type=resp.headers.get("content-type"),
    )


@router.post(
    "/claims",
    status_code=201,
    tags=["Claims"],
    response_model=ClaimResponse,
    responses=problem_responses(400, 401, 403, 404, 422, 503),
    summary="Déclarer un sinistre (customer uniquement, Idempotency-Key requis)",
)
async def create_claim(
    request: Request,
    user: UserInfo = Depends(require_roles("customer")),
) -> Response:
    return await forward_request(request, get_settings().claim_url, "/claims", user)


@router.get(
    "/claims/{claim_id}",
    tags=["Claims"],
    response_model=ClaimResponse,
    responses=problem_responses(401, 403, 404, 503),
    summary="Consulter un sinistre par son ID (renvoie 404 si un client demande le dossier d'un autre)",
)
async def get_claim(
    claim_id: str,
    request: Request,
    user: UserInfo = Depends(require_roles("customer", "adjuster", "admin")),
) -> Response:
    resp = await _send_upstream(request, get_settings().claim_url, f"/claims/{claim_id}", user)
    if resp.status_code == 200 and user.role == "customer":
        data = resp.json()
        if data.get("clientId") != user.client_id:
            raise ProblemError(404, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")
    return Response(
        content=resp.content,
        status_code=resp.status_code,
        headers=_response_headers(resp),
        media_type=resp.headers.get("content-type"),
    )


@router.post(
    "/claims/{claim_id}/transitions",
    tags=["Claims"],
    response_model=ClaimResponse,
    responses=problem_responses(401, 403, 404, 409, 422, 503),
    summary="Appliquer une transition de statut sur un sinistre",
)
async def transition_claim(
    claim_id: str,
    request: Request,
    user: UserInfo = Depends(require_roles("customer", "adjuster", "admin")),
) -> Response:
    if user.role == "customer":
        check_resp = await _send_upstream(
            request, get_settings().claim_url, f"/claims/{claim_id}", user, method_override="GET"
        )
        if check_resp.status_code != 200 or check_resp.json().get("clientId") != user.client_id:
            raise ProblemError(404, "claim-not-found", f"Sinistre '{claim_id}' introuvable.")
    return await forward_request(request, get_settings().claim_url, f"/claims/{claim_id}/transitions", user)
