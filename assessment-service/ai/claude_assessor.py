import base64
import logging
from typing import Any, Dict, List, Sequence

import anthropic
from pydantic import ValidationError

from ai.base import AssessmentOutcome
from ai.prompts import PROMPT_VERSION, SYSTEM_PROMPT, user_prompt
from domain.assessment import needs_review_fallback, normalize
from domain.images import PreparedImage
from schemas import DamageAssessment

logger = logging.getLogger("assessment-service")

FALLBACK_BETA = "server-side-fallback-2026-07-01"
FALLBACK_MODELS = frozenset(
    {"claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5", "claude-fable-5-1", "claude-fable-5-2"}
)
MAX_TOKENS = 16000


def _image_block(image: PreparedImage) -> Dict[str, Any]:
    return {
        "type": "image",
        "source": {
            "type": "base64",
            "media_type": image.media_type,
            "data": base64.standard_b64encode(image.data).decode(),
        },
    }


class ClaudeAssessor:
    provider = "claude"

    def __init__(self, client: anthropic.AsyncAnthropic, model: str, effort: str) -> None:
        self.client = client
        self.model = model
        self.effort = effort

    def _fallback_options(self) -> Dict[str, Any]:
        if self.model in FALLBACK_MODELS:
            return {"betas": [FALLBACK_BETA], "fallbacks": "default"}
        return {}

    def _outcome(self, assessment: DamageAssessment, model: str, usage: Any = None, reason: str = None):
        return AssessmentOutcome(
            assessment=assessment,
            provider=self.provider,
            model=model,
            prompt_version=PROMPT_VERSION,
            input_tokens=getattr(usage, "input_tokens", 0) or 0,
            output_tokens=getattr(usage, "output_tokens", 0) or 0,
            fallback_reason=reason,
        )

    async def assess(self, images: Sequence[PreparedImage], description: str) -> AssessmentOutcome:
        content: List[Dict[str, Any]] = [_image_block(image) for image in images]
        content.append({"type": "text", "text": user_prompt(description, len(images))})
        try:
            response = await self.client.beta.messages.parse(
                model=self.model,
                max_tokens=MAX_TOKENS,
                system=[{"type": "text", "text": SYSTEM_PROMPT, "cache_control": {"type": "ephemeral"}}],
                messages=[{"role": "user", "content": content}],
                thinking={"type": "adaptive"},
                output_config={"effort": self.effort},
                output_format=DamageAssessment,
                **self._fallback_options(),
            )
        except (anthropic.APIError, ValidationError) as exc:
            logger.warning("claude assessment failed", extra={"error": type(exc).__name__, "model": self.model})
            return self._outcome(needs_review_fallback(), self.model, reason=f"error:{type(exc).__name__}")
        if response.stop_reason != "end_turn" or response.parsed_output is None:
            category = getattr(response.stop_details, "category", None) if response.stop_details else None
            logger.warning(
                "claude assessment unusable",
                extra={"stop_reason": response.stop_reason, "category": category, "request_id": response._request_id},
            )
            return self._outcome(needs_review_fallback(), response.model, response.usage, response.stop_reason)
        return self._outcome(normalize(response.parsed_output), response.model, response.usage)
