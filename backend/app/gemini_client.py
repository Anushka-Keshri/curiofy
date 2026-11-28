"""Thin wrapper around the official google-genai SDK with JSON Schema validation + retry."""

import json
import logging
import re
import time
from typing import Any, Protocol
from google import genai
from google.genai import types
from jsonschema import ValidationError, validate

logger = logging.getLogger("curiofy.gemini")


class GeminiConfigError(RuntimeError):
    """Raised when live Gemini mode is enabled without GEMINI_API_KEY."""


class GeminiValidationError(RuntimeError):
    """Raised when Gemini fails JSON Schema validation even after retrying once."""


class GeminiTransport(Protocol):
    """Abstracts the raw SDK call so orchestration & retry logic are unit-testable."""

    def generate_json(
        self,
        *,
        model: str,
        contents: list[Any],
        json_schema: dict[str, Any],
        system_instruction: str,
        temperature: float,
        max_output_tokens: int = 6144,
    ) -> str: ...


class GoogleGenAITransport:
    """Production transport using the official google-genai SDK."""

    def __init__(self, api_key: str) -> None:
        if not api_key:
            raise GeminiConfigError(
                "GEMINI_API_KEY is not set. Add it to .env or set MOCK_GEMINI=true."
            )
        # 120s HTTP timeout prevents premature 504 DEADLINE_EXCEEDED on rich HTML codegen.
        self._client = genai.Client(
            api_key=api_key,
            http_options=types.HttpOptions(timeout=120_000),
        )

    def generate_json(
        self,
        *,
        model: str,
        contents: list[Any],
        json_schema: dict[str, Any],
        system_instruction: str,
        temperature: float,
        max_output_tokens: int = 6144,
    ) -> str:
        t0 = time.monotonic()
        # Gemini 4 models default to HIGH thinking, which adds 60-120s latency;
        # LOW keeps interactive classroom snaps and rich sandbox codegen fast.
        response = self._client.models.generate_content(
            model=model,
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                temperature=temperature,
                max_output_tokens=max_output_tokens,
                thinking_config=types.ThinkingConfig(
                    thinking_level=types.ThinkingLevel.LOW
                ),
                response_mime_type="application/json",
                response_json_schema=json_schema,
            ),
        )
        elapsed = time.monotonic() - t0
        text = response.text or ""
        logger.warning(
            "[gemini] model=%s chars=%d elapsed=%.2fs", model, len(text), elapsed
        )
        return text


def make_media_part(raw_bytes: bytes, mime_type: str) -> Any:
    """Construct a google-genai binary Part (image or audio), stripping codec params."""
    clean_mime = mime_type.split(";", 1)[0].strip() or "application/octet-stream"
    return types.Part.from_bytes(data=raw_bytes, mime_type=clean_mime)


def make_image_part(image_bytes: bytes, mime_type: str) -> Any:
    """Construct a google-genai binary image Part."""
    return make_media_part(image_bytes, mime_type)


def _strip_code_fences(raw: str) -> str:
    text = raw.strip()
    match = re.match(r"^```(?:json)?\s*(.*?)\s*```$", text, flags=re.DOTALL)
    return match.group(1).strip() if match else text


def generate_validated_json(
    *,
    transport: GeminiTransport,
    model: str,
    contents: list[Any],
    json_schema: dict[str, Any],
    system_instruction: str,
    temperature: float = 0.1,
    max_output_tokens: int = 6144,
) -> dict[str, Any]:
    """
    Call Gemini for structured JSON, validate against json_schema, and retry ONCE
    with the validation error fed back to the model if the first attempt is invalid.
    """
    attempt_contents = list(contents)
    last_error = ""

    for attempt in range(2):
        kwargs: dict[str, Any] = {
            "model": model,
            "contents": attempt_contents,
            "json_schema": json_schema,
            "system_instruction": system_instruction,
            "temperature": temperature,
        }
        if max_output_tokens != 6144:
            kwargs["max_output_tokens"] = max_output_tokens
        raw = transport.generate_json(**kwargs)
        cleaned = _strip_code_fences(raw)

        try:
            parsed = json.loads(cleaned)
            if not isinstance(parsed, dict):
                raise ValidationError("Top-level JSON value must be an object.")
            validate(instance=parsed, schema=json_schema)
            return parsed
        except (json.JSONDecodeError, ValidationError) as exc:
            last_error = str(exc)
            if attempt == 0:
                # Feed the exact schema error back so Gemini corrects its output on retry.
                attempt_contents = list(contents) + [
                    (
                        "Your previous JSON output was invalid.\n"
                        f"Previous output: {cleaned[:1500]}\n"
                        f"Validation error: {last_error}\n"
                        "Return ONLY valid JSON strictly matching the required schema."
                    )
                ]

    raise GeminiValidationError(
        f"Gemini response failed JSON schema validation after retry: {last_error}"
    )

