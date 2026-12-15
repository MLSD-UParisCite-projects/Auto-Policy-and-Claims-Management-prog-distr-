import asyncio
import logging
import time
import uuid
from datetime import datetime
from typing import Annotated, List, Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from starlette.concurrency import run_in_threadpool

from ai import Assessor
from clients.policy_client import PolicyClient, PolicyInfo, PolicyNotFoundError
from core.errors import ProblemError, problem_responses
from core.settings import Settings, get_settings
from domain.images import ImageTooLargeError, InvalidImageError, PreparedImage, prepare_image, sniff_media_type
from fraud.features import ClaimContext
from fraud.score import FraudScorer
from schemas import NO_NUL, AiAudit, AssessmentResponse, IsoDate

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
) -> Optional[ClaimContext]:
    given = [value is not None for value in (policy_id, incident_date, claimed_amount)]
    if not any(given):
        return None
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
        return None
    return ClaimContext(
        policy_id=policy.policy_id,
        claimed_amount=claimed_amount,
        coverage_limit=policy.coverage_limit,
        policy_start=policy.start_date,
        incident_date=incident_date,
        declared_at=now,
        claims_last_12_months=prior_claims,
    )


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
    responses=problem_responses(400, 404, 413, 415),
)
async def create_assessment(
    photos: Photos,
    description: Description,
    policy_id: PolicyIdField = None,
    incident_date: IncidentDateField = None,
    claimed_amount: ClaimedAmountField = None,
    claims_last_12_months: PriorClaimsField = 0,
    assessor: Assessor = Depends(get_assessor),
    scorer: FraudScorer = Depends(get_scorer),
    policy_client: PolicyClient = Depends(get_policy_client),
    settings: Settings = Depends(get_settings),
):
    now = datetime.now(ZoneInfo(settings.timezone))
    context = await _claim_context(policy_client, policy_id, incident_date, claimed_amount, claims_last_12_months, now)
    images = [await _read_photo(photo, n, settings) for n, photo in enumerate(photos, start=1)]
    start = time.perf_counter()
    outcome = await assessor.assess(images, description)
    latency_ms = round((time.perf_counter() - start) * 1000, 2)
    fraud = scorer.score(context, outcome.assessment, outcome.fallback_reason) if context else None
    assessment_id = uuid.uuid4()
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
    return AssessmentResponse(
        assessment_id=assessment_id,
        status="COMPLETED",
        assessment=outcome.assessment,
        fraud=fraud,
        ai=AiAudit(
            provider=outcome.provider,
            model=outcome.model,
            prompt_version=outcome.prompt_version,
            input_tokens=outcome.input_tokens,
            output_tokens=outcome.output_tokens,
            latency_ms=latency_ms,
            fallback_reason=outcome.fallback_reason,
        ),
    )
