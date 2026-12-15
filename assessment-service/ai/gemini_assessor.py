import logging
from typing import Any, List, Sequence, Union

from google import genai
from google.genai import errors, types
from pydantic import ValidationError

from ai.base import AssessmentOutcome
from ai.prompts import PROMPT_VERSION, SYSTEM_PROMPT, user_prompt
from domain.assessment import needs_review_fallback, normalize
from domain.images import PreparedImage
from schemas import DamageAssessment

logger = logging.getLogger("assessment-service")

MAX_OUTPUT_TOKENS = 16000


class GeminiAssessor:
    provider = "gemini"

    def __init__(self, client: genai.Client, model: str) -> None:
        self.client = client
        self.model = model
        self.config = types.GenerateContentConfig(
            system_instruction=SYSTEM_PROMPT,
            response_mime_type="application/json",
            response_json_schema=DamageAssessment.model_json_schema(),
            max_output_tokens=MAX_OUTPUT_TOKENS,
        )

    def _outcome(self, assessment: DamageAssessment, model: str, usage: Any = None, reason: str = None):
        output_tokens = (getattr(usage, "candidates_token_count", 0) or 0) + (
            getattr(usage, "thoughts_token_count", 0) or 0
        )
        return AssessmentOutcome(
            assessment=assessment,
            provider=self.provider,
            model=model,
            prompt_version=PROMPT_VERSION,
            input_tokens=getattr(usage, "prompt_token_count", 0) or 0,
            output_tokens=output_tokens,
            fallback_reason=reason,
        )

    async def assess(self, images: Sequence[PreparedImage], description: str) -> AssessmentOutcome:
        contents: List[Union[types.Part, str]] = [
            types.Part.from_bytes(data=image.data, mime_type=image.media_type) for image in images
        ]
        contents.append(user_prompt(description, len(images)))
        try:
            response = await self.client.aio.models.generate_content(
                model=self.model, contents=contents, config=self.config
            )
        except errors.APIError as exc:
            logger.warning("gemini assessment failed", extra={"error": type(exc).__name__, "code": exc.code})
            return self._outcome(needs_review_fallback(), self.model, reason=f"error:{type(exc).__name__}")
        model = response.model_version or self.model
        candidate = response.candidates[0] if response.candidates else None
        finish = candidate.finish_reason if candidate else None
        if finish != types.FinishReason.STOP:
            block = getattr(response.prompt_feedback, "block_reason", None)
            reason = (finish.name if finish else None) or (block.name if block else None) or "no_candidate"
            logger.warning("gemini assessment unusable", extra={"finish_reason": reason, "model": model})
            return self._outcome(needs_review_fallback(), model, response.usage_metadata, reason.lower())
        try:
            assessment = DamageAssessment.model_validate_json(response.text or "")
        except ValidationError:
            logger.warning("gemini returned invalid json", extra={"model": model})
            return self._outcome(needs_review_fallback(), model, response.usage_metadata, "invalid_output")
        return self._outcome(normalize(assessment), model, response.usage_metadata)
