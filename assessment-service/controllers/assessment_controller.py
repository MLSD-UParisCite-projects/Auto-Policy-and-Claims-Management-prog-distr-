import asyncio
import logging
import time
import uuid
from typing import Annotated, List

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from starlette.concurrency import run_in_threadpool

from ai import Assessor
from core.errors import ProblemError, problem_responses
from core.settings import Settings, get_settings
from domain.images import ImageTooLargeError, InvalidImageError, PreparedImage, prepare_image, sniff_media_type
from schemas import NO_NUL, AiAudit, AssessmentResponse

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


def get_assessor(request: Request) -> Assessor:
    return request.app.state.assessor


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
    responses=problem_responses(400, 413, 415),
)
async def create_assessment(
    photos: Photos,
    description: Description,
    assessor: Assessor = Depends(get_assessor),
    settings: Settings = Depends(get_settings),
):
    images = [await _read_photo(photo, n, settings) for n, photo in enumerate(photos, start=1)]
    start = time.perf_counter()
    outcome = await assessor.assess(images, description)
    latency_ms = round((time.perf_counter() - start) * 1000, 2)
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
        },
    )
    return AssessmentResponse(
        assessment_id=assessment_id,
        status="COMPLETED",
        assessment=outcome.assessment,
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
