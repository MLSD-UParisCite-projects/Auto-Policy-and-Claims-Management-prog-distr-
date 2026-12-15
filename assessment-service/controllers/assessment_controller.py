import asyncio
import logging
import time
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, List, Optional, Tuple
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, Form, Header, Path, Request, Response, UploadFile
from fastapi.responses import FileResponse
from sqlmodel.ext.asyncio.session import AsyncSession
from starlette.concurrency import run_in_threadpool

from ai import Assessor
from clients.policy_client import PolicyClient, PolicyInfo, PolicyNotFoundError
from core.errors import ProblemError, problem_responses
from core.settings import Settings, get_settings
from db.models import AssessmentRow, PhotoRow
from db.repository import AssessmentRepository, PhotoReuse
from db.session import get_session
from domain.images import ImageTooLargeError, InvalidImageError, PreparedImage, prepare_image, sniff_media_type
from fraud.features import ClaimContext
from fraud.score import FraudScorer
from schemas import (
    NO_NUL,
    AiAudit,
    AssessmentDetails,
    AssessmentResponse,
    AssessmentSummary,
    DamageAssessment,
    FraudAssessment,
    IsoDate,
)
from storage.photos import PhotoStore

router = APIRouter(prefix="/assessments", tags=["Assessments"])
logger = logging.getLogger("assessment-service")
_image_slots = asyncio.Semaphore(get_settings().image_workers)

Photos = Annotated[
    List[UploadFile],
    File(
        min_length=1,
        max_length=get_settings().max_photos,
        description="1 à 6 photos du véhicule (JPEG, PNG ou WebP, 5 Mo maximum chacune).",
    ),
]
Description = Annotated[
    str,
    Form(min_length=1, max_length=2000, pattern=NO_NUL, description="Description du sinistre par l'assuré."),
]
PolicyIdField = Annotated[
    Optional[str],
    Form(
        alias="policyId",
        min_length=1,
        max_length=64,
        pattern=NO_NUL,
        description="Numéro de police (active le score de fraude).",
    ),
]
IncidentDateField = Annotated[
    Optional[IsoDate], Form(alias="incidentDate", description="Date du sinistre (AAAA-MM-JJ).")
]
ClaimedAmountField = Annotated[
    Optional[float],
    Form(alias="claimedAmount", gt=0, le=10_000_000, allow_inf_nan=False, description="Montant réclamé en euros."),
]
PriorClaimsField = Annotated[
    int,
    Form(alias="claimsLast12Months", ge=0, le=50, description="Nombre de sinistres déclarés sur les 12 derniers mois."),
]

STAFF_ROLES = frozenset({"adjuster", "admin"})
ROLES = STAFF_ROLES | {"customer"}


@dataclass(frozen=True)
class Caller:
    role: Optional[str]
    client_id: Optional[str]

    @property
    def is_customer(self) -> bool:
        return self.role == "customer"


def get_caller(
    x_user_role: Annotated[Optional[str], Header(max_length=32, include_in_schema=False)] = None,
    x_client_id: Annotated[Optional[str], Header(max_length=64, include_in_schema=False)] = None,
) -> Caller:
    if x_user_role is not None and x_user_role not in ROLES:
        raise ProblemError(403, "forbidden", "Rôle inconnu.")
    if x_user_role == "customer" and not x_client_id:
        raise ProblemError(403, "forbidden", "Client non identifié.")
    return Caller(x_user_role, x_client_id)


def get_photo_store(request: Request) -> PhotoStore:
    return request.app.state.photo_store


def get_assessor(request: Request) -> Assessor:
    return request.app.state.assessor


def get_scorer(request: Request) -> FraudScorer:
    return request.app.state.fraud_scorer


def get_policy_client(request: Request) -> PolicyClient:
    return request.app.state.policy_client


async def _claim_context(
    policy_client: PolicyClient,
    policy_id: Optional[str],
    incident_date,
    claimed_amount: Optional[float],
    prior_claims: int,
    now: datetime,
    caller: Caller,
) -> Tuple[Optional[ClaimContext], Optional[PolicyInfo]]:
    given = [value is not None for value in (policy_id, incident_date, claimed_amount)]
    if not any(given):
        return None, None
    if not all(given):
        raise ProblemError(
            400,
            "incomplete-claim-context",
            "policyId, incidentDate et claimedAmount doivent être fournis ensemble.",
        )
    if incident_date > now.date():
        raise ProblemError(400, "incident-in-future", "La date du sinistre ne peut pas être dans le futur.")
    try:
        policy: Optional[PolicyInfo] = await policy_client.get_policy(policy_id)
    except PolicyNotFoundError:
        raise ProblemError(404, "policy-not-found", f"La police '{policy_id}' n'existe pas.") from None
    if policy is None:
        return None, None
    if caller.is_customer and policy.client_id != caller.client_id:
        raise ProblemError(403, "policy-not-owned", "Cette police n'appartient pas à ce client.")
    context = ClaimContext(
        policy_id=policy.policy_id,
        claimed_amount=claimed_amount,
        coverage_limit=policy.coverage_limit,
        policy_start=policy.start_date,
        incident_date=incident_date,
        declared_at=now,
        claims_last_12_months=prior_claims,
    )
    return context, policy


def _reuse_reasons(reuses: List[PhotoReuse]) -> List[str]:
    return [
        f"La photo n°{reuse.n} a déjà été utilisée dans l'expertise {reuse.assessment_id} (police {reuse.policy_id})."
        for reuse in reuses
    ]


def _save_photos(store: PhotoStore, assessment_id: uuid.UUID, images: List[PreparedImage]) -> List[PhotoRow]:
    rows = []
    for n, image in enumerate(images, start=1):
        path = store.save(image.sha256, image.media_type, image.data)
        rows.append(
            PhotoRow(
                assessment_id=assessment_id,
                n=n,
                path=path,
                media_type=image.media_type,
                sha256=image.sha256,
                size_bytes=len(image.data),
                width=image.width,
                height=image.height,
            )
        )
    return rows


def _ensure_can_read(row: Optional[AssessmentRow], caller: Caller, assessment_id: uuid.UUID) -> AssessmentRow:
    if row is None or (caller.is_customer and row.client_id != caller.client_id):
        raise ProblemError(404, "assessment-not-found", f"L'expertise {assessment_id} n'existe pas.")
    return row


async def _read_photo(photo: UploadFile, n: int, settings: Settings) -> PreparedImage:
    data = await photo.read(settings.max_photo_bytes + 1)
    if len(data) > settings.max_photo_bytes:
        limit_mb = settings.max_photo_bytes // (1024 * 1024)
        raise ProblemError(413, "photo-too-large", f"La photo n°{n} dépasse {limit_mb} Mo.")
    media_type = sniff_media_type(data)
    if media_type is None:
        raise ProblemError(415, "unsupported-media-type", f"La photo n°{n} doit être au format JPEG, PNG ou WebP.")
    try:
        async with _image_slots:
            return await run_in_threadpool(prepare_image, data, media_type, settings.max_image_side)
    except ImageTooLargeError as exc:
        megapixels = exc.max_pixels // 1_000_000
        raise ProblemError(413, "image-too-large", f"La photo n°{n} dépasse {megapixels} mégapixels.") from None
    except InvalidImageError:
        raise ProblemError(400, "invalid-image", f"La photo n°{n} est illisible.") from None


@router.post(
    "",
    status_code=201,
    response_model=AssessmentResponse,
    summary="Analyser les photos d'un sinistre",
    responses=problem_responses(400, 403, 404, 413, 415),
)
async def create_assessment(
    response: Response,
    photos: Photos,
    description: Description,
    policy_id: PolicyIdField = None,
    incident_date: IncidentDateField = None,
    claimed_amount: ClaimedAmountField = None,
    claims_last_12_months: PriorClaimsField = 0,
    caller: Caller = Depends(get_caller),
    assessor: Assessor = Depends(get_assessor),
    scorer: FraudScorer = Depends(get_scorer),
    policy_client: PolicyClient = Depends(get_policy_client),
    store: PhotoStore = Depends(get_photo_store),
    session: AsyncSession = Depends(get_session),
    settings: Settings = Depends(get_settings),
):
    now = datetime.now(ZoneInfo(settings.timezone))
    context, policy = await _claim_context(
        policy_client, policy_id, incident_date, claimed_amount, claims_last_12_months, now, caller
    )
    images = [await _read_photo(photo, n, settings) for n, photo in enumerate(photos, start=1)]
    start = time.perf_counter()
    outcome = await assessor.assess(images, description)
    latency_ms = round((time.perf_counter() - start) * 1000, 2)
    repository = AssessmentRepository(session)
    fraud = None
    if context is not None:
        reuses = await repository.reused_photos([image.sha256 for image in images], context.policy_id)
        fraud = scorer.score(context, outcome.assessment, outcome.fallback_reason, _reuse_reasons(reuses))
    assessment_id = uuid.uuid4()
    ai = AiAudit(
        provider=outcome.provider,
        model=outcome.model,
        prompt_version=outcome.prompt_version,
        input_tokens=outcome.input_tokens,
        output_tokens=outcome.output_tokens,
        latency_ms=latency_ms,
        fallback_reason=outcome.fallback_reason,
    )
    photo_rows = await run_in_threadpool(_save_photos, store, assessment_id, images)
    row = AssessmentRow(
        id=assessment_id,
        policy_id=policy.policy_id if policy else policy_id,
        client_id=policy.client_id if policy else caller.client_id,
        created_at=now,
        description=description,
        provider=ai.provider,
        model=ai.model,
        prompt_version=ai.prompt_version,
        input_tokens=ai.input_tokens,
        output_tokens=ai.output_tokens,
        latency_ms=ai.latency_ms,
        fallback_reason=ai.fallback_reason,
        assessment=outcome.assessment.model_dump(mode="json"),
        fraud=fraud.model_dump(mode="json") if fraud else None,
    )
    await repository.add(row, photo_rows)
    logger.info(
        "assessment completed",
        extra={
            "assessment_id": str(assessment_id),
            "provider": outcome.provider,
            "model": outcome.model,
            "photos": len(images),
            "input_tokens": outcome.input_tokens,
            "output_tokens": outcome.output_tokens,
            "latency_ms": latency_ms,
            "fallback_reason": outcome.fallback_reason,
            "fraud_score": fraud.score if fraud else None,
            "fraud_level": fraud.level if fraud else None,
        },
    )
    response.headers["Location"] = f"/assessments/{assessment_id}"
    return AssessmentResponse(
        assessment_id=assessment_id, status="COMPLETED", assessment=outcome.assessment, fraud=fraud, ai=ai
    )


@router.get(
    "/{assessment_id}",
    response_model=AssessmentSummary,
    summary="Résumé d'une expertise (utilisé par claim-service pour le tri)",
    responses=problem_responses(403, 404),
)
async def get_assessment(
    assessment_id: uuid.UUID,
    caller: Caller = Depends(get_caller),
    session: AsyncSession = Depends(get_session),
):
    repository = AssessmentRepository(session)
    row = _ensure_can_read(await repository.get(assessment_id), caller, assessment_id)
    assessment = DamageAssessment.model_validate(row.assessment)
    fraud = FraudAssessment.model_validate(row.fraud) if row.fraud else None
    return AssessmentSummary(
        assessment_id=row.id,
        policy_id=row.policy_id,
        client_id=row.client_id,
        created_at=row.created_at,
        severity=assessment.overall_severity,
        cost_min=assessment.estimated_cost_min_eur,
        cost_max=assessment.estimated_cost_max_eur,
        ai_consistent=assessment.consistent_with_description,
        needs_human_review=assessment.needs_human_review,
        fraud_score=fraud.score if fraud else None,
        fraud_level=fraud.level if fraud else None,
        reasons=fraud.reasons if fraud else [],
        summary=assessment.summary,
        photo_count=await repository.photo_count(assessment_id),
        details=AssessmentDetails(
            assessment=assessment,
            fraud=fraud,
            ai=AiAudit(
                provider=row.provider,
                model=row.model,
                prompt_version=row.prompt_version,
                input_tokens=row.input_tokens,
                output_tokens=row.output_tokens,
                latency_ms=row.latency_ms,
                fallback_reason=row.fallback_reason,
            ),
        ),
    )


@router.get(
    "/{assessment_id}/photos/{n}",
    response_class=FileResponse,
    summary="Télécharger une photo d'une expertise",
    responses={
        200: {"content": {"image/jpeg": {}, "image/png": {}, "image/webp": {}}, "description": "La photo"},
        **problem_responses(403, 404),
    },
)
async def get_photo(
    assessment_id: uuid.UUID,
    n: Annotated[int, Path(ge=1, le=6)],
    caller: Caller = Depends(get_caller),
    store: PhotoStore = Depends(get_photo_store),
    session: AsyncSession = Depends(get_session),
):
    repository = AssessmentRepository(session)
    _ensure_can_read(await repository.get(assessment_id), caller, assessment_id)
    photo = await repository.photo(assessment_id, n)
    path = store.resolve(photo.path) if photo else None
    if path is None:
        raise ProblemError(404, "photo-not-found", f"La photo n°{n} de l'expertise {assessment_id} n'existe pas.")
    return FileResponse(
        path,
        media_type=photo.media_type,
        headers={"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"},
    )
