from ai.base import AssessmentOutcome, Assessor
from ai.mock_assessor import MockAssessor
from core.settings import Settings


def build_assessor(settings: Settings) -> Assessor:
    if settings.ai_mode == "claude":
        import anthropic

        from ai.claude_assessor import ClaudeAssessor

        client = anthropic.AsyncAnthropic(timeout=settings.ai_timeout_seconds, max_retries=2)
        if client.api_key is None and client.auth_token is None and client.credentials is None:
            raise RuntimeError("AI_MODE=claude requires ANTHROPIC_API_KEY (or an `ant auth login` profile).")
        return ClaudeAssessor(client, settings.claude_model, settings.claude_effort)
    if settings.ai_mode == "gemini":
        from google import genai
        from google.genai import types

        from ai.gemini_assessor import GeminiAssessor

        options = types.HttpOptions(
            timeout=int(settings.ai_timeout_seconds * 1000),
            retry_options=types.HttpRetryOptions(attempts=3),
        )
        try:
            client = genai.Client(http_options=options)
        except ValueError as exc:
            raise RuntimeError("AI_MODE=gemini requires GEMINI_API_KEY (or GOOGLE_API_KEY).") from exc
        return GeminiAssessor(client, settings.gemini_model)
    return MockAssessor()


__all__ = ["AssessmentOutcome", "Assessor", "MockAssessor", "build_assessor"]
