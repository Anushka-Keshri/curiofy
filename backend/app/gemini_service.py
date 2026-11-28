"""Gemini orchestration for /api/snap (classify + extract), /api/ask, and /api/explain."""

import base64
import binascii
import json
from typing import Any

from app.config import Settings
from app.gemini_client import (
    GeminiTransport,
    GoogleGenAITransport,
    generate_validated_json,
    make_image_part,
    make_media_part,
)
from app.models import (
    AskRequest,
    AskResponse,
    Envelope,
    ExplainRequest,
    ExplainResponse,
    SnapRequest,
    TranscribeRequest,
    TranscribeResponse,
)
from app.schemas import load_plugin_schemas

CLASSIFY_CONFIDENCE_THRESHOLD = 0.65

EXPLAIN_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["explanation"],
    "additionalProperties": False,
    "properties": {
        "explanation": {"type": "string", "minLength": 1},
    },
}


def decode_base64_payload(raw: str, label: str = "media") -> bytes:
    """Decode raw base64 or a data-URI (data:...;base64,...) into bytes."""
    payload = raw.split(",", 1)[1] if "," in raw and raw.startswith("data:") else raw
    try:
        return base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError(f"Invalid base64 {label} payload.") from exc


def _build_classify_schema(registered_domains: list[str]) -> dict[str, Any]:
    return {
        "type": "object",
        "required": ["domain", "confidence", "short_description"],
        "additionalProperties": False,
        "properties": {
            "domain": {"type": "string", "enum": [*registered_domains, "generic"]},
            "confidence": {"type": "number", "minimum": 0, "maximum": 1},
            "short_description": {"type": "string", "minLength": 1},
        },
    }


def _build_envelope_schema(domain: str, spec_schema: dict[str, Any]) -> dict[str, Any]:
    return {
        "type": "object",
        "required": [
            "domain",
            "title",
            "summary",
            "spec",
            "uncertain",
            "assumptions",
        ],
        "additionalProperties": False,
        "properties": {
            "domain": {"type": "string", "const": domain},
            "title": {"type": "string", "minLength": 1},
            "summary": {"type": "string", "minLength": 1},
            "spec": spec_schema,
            "uncertain": {"type": "array", "items": {"type": "string"}},
            "assumptions": {"type": "array", "items": {"type": "string"}},
        },
    }


def _build_ask_schema(
    registered_domains: list[str], allowed_patch_ops: dict[str, Any] | None
) -> dict[str, Any]:
    ops_schema = allowed_patch_ops or {"type": "array", "items": {"type": "object"}}
    return {
        "type": "object",
        "required": ["action", "ops", "note"],
        "additionalProperties": False,
        "properties": {
            "action": {"type": "string", "enum": ["patch", "switch_domain"]},
            "ops": ops_schema,
            "target_domain": {
                "type": ["string", "null"],
                "enum": [*registered_domains, "generic", None],
            },
            "note": {"type": "string"},
        },
    }


def snap_with_gemini(
    req: SnapRequest,
    settings: Settings,
    transport: GeminiTransport | None = None,
) -> Envelope:
    """
    Two-step /api/snap routing:
      1. Classify diagram (+ optional question) into a registered plugin domain or 'generic'.
      2. If confident & registered, extract using ONLY that plugin's specSchema & hints;
         otherwise route to a 'generic' envelope.
    """
    if not req.image_base64:
        raise ValueError("image_base64 is required when MOCK_GEMINI is false.")

    image_bytes = decode_base64_payload(req.image_base64, "image")
    image_part = make_image_part(image_bytes, req.mime_type)
    client = transport or GoogleGenAITransport(settings.gemini_api_key)

    schemas = load_plugin_schemas()
    registered_domains = sorted(schemas.keys())

    # Step 1: Classify
    classify_prompt = (
        "Classify this science class diagram or sketch.\n"
        f"Available built-in simulation domains: {', '.join(registered_domains)}.\n"
        "Pick a built-in domain ONLY if the diagram clearly belongs to it; "
        "otherwise return domain='generic'.\n"
        f"Student question (optional): {req.question or 'None'}\n"
        f"Respond with short_description in language '{req.language}'."
    )
    classification = generate_validated_json(
        transport=client,
        model=settings.gemini_model_runtime,
        contents=[classify_prompt, image_part],
        json_schema=_build_classify_schema(registered_domains),
        system_instruction=(
            "You are a precise science diagram classifier for Curiofy. "
            "Output strict JSON matching the schema."
        ),
    )

    domain = classification["domain"]
    confidence = float(classification["confidence"])
    short_desc = classification["short_description"]

    if domain not in schemas or confidence < CLASSIFY_CONFIDENCE_THRESHOLD:
        return Envelope(
            domain="generic",
            title=short_desc[:80],
            summary=short_desc,
            spec={"description": short_desc, "question": req.question or ""},
            uncertain=[],
            assumptions=[
                f"Routed to generic simulator (classified as '{domain}' with confidence {confidence:.2f})."
            ],
        )

    # Step 2: Extract using ONLY the chosen plugin's specSchema and extractionHints.
    plugin = schemas[domain]
    extract_prompt = (
        f"Extract the {domain} diagram into a runnable Curiofy Envelope.\n"
        f"Domain extraction hints:\n{plugin['extractionHints']}\n\n"
        f"Diagram description: {short_desc}\n"
        f"Student question (optional): {req.question or 'None'}\n"
        f"Write 'title', 'summary', and 'assumptions' in language '{req.language}'.\n"
        "List any illegible or guessed component IDs in 'uncertain' and state defaults in 'assumptions'."
    )
    extracted = generate_validated_json(
        transport=client,
        model=settings.gemini_model_runtime,
        contents=[extract_prompt, image_part],
        json_schema=_build_envelope_schema(domain, plugin["specSchema"]),
        system_instruction=(
            "You extract structured physics/science specifications from diagrams. "
            "Never evaluate whether the setup works—only faithfully extract the structure. "
            "Output strict JSON matching the schema."
        ),
    )
    return Envelope.model_validate(extracted)


def ask_with_gemini(
    req: AskRequest,
    settings: Settings,
    transport: GeminiTransport | None = None,
) -> AskResponse:
    """
    Translate a student's spoken (audio) or typed 'what if?' question into
    schema-validated patch ops for the active plugin, or a domain switch request.
    """
    if not (req.question_text and req.question_text.strip()) and not req.audio_base64:
        raise ValueError("Provide either question_text or audio_base64.")

    client = transport or GoogleGenAITransport(settings.gemini_api_key)
    schemas = load_plugin_schemas()
    registered_domains = sorted(schemas.keys())
    plugin = schemas.get(req.envelope.domain)

    prompt = (
        f"A student is exploring a '{req.envelope.domain}' simulation and asked a follow-up question "
        f"(language: '{req.language}').\n\n"
        f"Current Envelope:\n{json.dumps(req.envelope.model_dump(), indent=2)}\n\n"
        f"Typed question (if provided): {req.question_text or '(listen to the attached audio)'}\n\n"
        f"Available domains: {', '.join([*registered_domains, 'generic'])}.\n"
        "Rules:\n"
        "1. If the question modifies the current simulation (e.g. adding a bulb, changing a parameter, "
        "toggling a switch, or updating a formula), return action='patch' with ONLY valid ops matching "
        "this domain's allowedPatchOps schema.\n"
        "2. For circuits, every add_component op MUST include full component fields matching specSchema "
        "(e.g. {'op':'add_component','component':{'id':'L2','type':'bulb','resistance':10,'rated_voltage':9}}). "
        "When adding in series, disconnect the existing wire into B1.- and connect the new component cleanly "
        "into the loop (e.g. disconnect L1.b–B1.-, connect L1.b–L2.a, connect L2.b–B1.-). When adding in "
        "parallel, connect both terminals across the target branch (e.g. B1.+–L2.a and L2.b–B1.-).\n"
        "3. If the student wants a completely different topic/domain, return action='switch_domain' "
        "with ops=[] and target_domain set.\n"
        f"4. Write 'note' briefly summarizing the change in language '{req.language}'. Never predict "
        "simulation outcomes—the deterministic browser solver computes them."
    )

    contents: list[Any] = [prompt]
    if req.audio_base64:
        audio_bytes = decode_base64_payload(req.audio_base64, "audio")
        contents.append(make_media_part(audio_bytes, req.audio_mime_type))

    ask_schema = _build_ask_schema(
        registered_domains, plugin["allowedPatchOps"] if plugin else None
    )
    data = generate_validated_json(
        transport=client,
        model=settings.gemini_model_runtime,
        contents=contents,
        json_schema=ask_schema,
        system_instruction=(
            "You translate student voice/text 'what if?' questions into strict JSON patch ops "
            "for Curiofy's deterministic simulation plugins. Output ONLY valid JSON matching the schema."
        ),
        temperature=0.1,
    )
    return AskResponse.model_validate(data)


def explain_with_gemini(
    req: ExplainRequest,
    settings: Settings,
    transport: GeminiTransport | None = None,
) -> ExplainResponse:
    """
    Generate a plain-language explanation grounded STRICTLY in solver numbers and issue codes.
    """
    client = transport or GoogleGenAITransport(settings.gemini_api_key)
    issues_payload = [issue.model_dump() for issue in req.issues]

    prompt = (
        f"Explain the deterministic simulation results to a student in language '{req.language}'.\n\n"
        f"Envelope:\n{json.dumps(req.envelope.model_dump(), indent=2)}\n\n"
        f"Deterministic solver results:\n{json.dumps(req.simulation_result, indent=2)}\n\n"
        f"Solver issues (ground truth):\n{json.dumps(issues_payload, indent=2)}\n\n"
        "Rules:\n"
        "1. Use ONLY the provided issue codes and numbers from the solver results above.\n"
        "2. NEVER guess, invent numbers, or contradict the solver.\n"
        "3. If issues are present, explain clearly why the failure or warning happened and how to fix it.\n"
        "4. If issues is empty, explain how the setup behaves using the exact solver numbers.\n"
        "5. Keep it concise (3-5 sentences), friendly, and suitable for a student."
    )

    data = generate_validated_json(
        transport=client,
        model=settings.gemini_model_runtime,
        contents=[prompt],
        json_schema=EXPLAIN_SCHEMA,
        system_instruction=(
            "You are Curiofy, a science tutor. You NEVER decide whether a setup works—"
            "you ONLY explain the deterministic solver's provided issue codes and numbers."
        ),
        temperature=0.2,
    )
    return ExplainResponse(explanation=data["explanation"], language=req.language)


TRANSCRIBE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["transcript"],
    "additionalProperties": False,
    "properties": {
        "transcript": {"type": "string"},
    },
}


def transcribe_with_gemini(
    req: TranscribeRequest,
    settings: Settings,
    transport: GeminiTransport | None = None,
) -> TranscribeResponse:
    """Transcribe a student's voice recording to editable text before applying."""
    client = transport or GoogleGenAITransport(settings.gemini_api_key)
    audio_bytes = decode_base64_payload(req.audio_base64, "audio")
    audio_part = make_media_part(audio_bytes, req.audio_mime_type)

    data = generate_validated_json(
        transport=client,
        model=settings.gemini_model_runtime,
        contents=[
            (
                f"Transcribe this short science question accurately (expected language: '{req.language}'). "
                "Return ONLY the spoken text with clean punctuation and no extra commentary."
            ),
            audio_part,
        ],
        json_schema=TRANSCRIBE_SCHEMA,
        system_instruction="You accurately transcribe spoken audio to plain text JSON.",
        temperature=0.0,
    )
    return TranscribeResponse(transcript=data["transcript"].strip())
