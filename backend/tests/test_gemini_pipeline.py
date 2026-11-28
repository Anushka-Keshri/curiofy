"""Unit tests for Milestone 3 Gemini classify -> extract, explain, and retry-once validation."""

import base64
import json
from typing import Any
import pytest

from app.config import Settings
from app.gemini_client import GeminiValidationError
from app.gemini_service import ask_with_gemini, explain_with_gemini, snap_with_gemini
from app.models import AskRequest, Envelope, ExplainRequest, SimulationIssue, SnapRequest

TINY_PNG_B64 = base64.b64encode(b"\x89PNG\r\n\x1a\nfake-png-bytes").decode("ascii")
TINY_AUDIO_B64 = base64.b64encode(b"fake-webm-audio-bytes").decode("ascii")


class FakeTransport:
    """Queues scripted JSON replies and records every prompt/schema sent to Gemini."""

    def __init__(self, responses: list[str]) -> None:
        self._responses = list(responses)
        self.calls: list[dict[str, Any]] = []

    def generate_json(
        self,
        *,
        model: str,
        contents: list[Any],
        json_schema: dict[str, Any],
        system_instruction: str,
        temperature: float,
    ) -> str:
        self.calls.append(
            {
                "model": model,
                "contents": contents,
                "json_schema": json_schema,
                "system_instruction": system_instruction,
                "temperature": temperature,
            }
        )
        return self._responses.pop(0)


def _live_settings() -> Settings:
    return Settings(
        mock_gemini=False,
        gemini_api_key="test-key",
        gemini_model_runtime="gemini-4-hydrogen",
        gemini_model_codegen="gemini-4-neon",
    )


def test_snap_two_step_classify_then_extract_circuit():
    valid_envelope = {
        "domain": "circuit",
        "title": "9V Battery with Overvoltage Bulb",
        "summary": "A 9V battery wired to a 6V-rated 10-ohm bulb.",
        "spec": {
            "components": [
                {"id": "B1", "type": "battery", "voltage": 9},
                {"id": "L1", "type": "bulb", "resistance": 10, "rated_voltage": 6},
            ],
            "connections": [["B1.+", "L1.a"], ["L1.b", "B1.-"]],
        },
        "uncertain": ["L1"],
        "assumptions": ["Assumed bulb resistance is 10 Ohms."],
    }
    transport = FakeTransport(
        [
            json.dumps(
                {
                    "domain": "circuit",
                    "confidence": 0.94,
                    "short_description": "Simple battery and bulb circuit",
                }
            ),
            json.dumps(valid_envelope),
        ]
    )

    req = SnapRequest(
        image_base64=f"data:image/png;base64,{TINY_PNG_B64}",
        mime_type="image/png",
        question="Will this bulb burn out?",
        language="en",
    )
    env = snap_with_gemini(req, _live_settings(), transport=transport)

    assert env.domain == "circuit"
    assert env.uncertain == ["L1"]
    assert len(transport.calls) == 2
    assert transport.calls[0]["model"] == "gemini-4-hydrogen"
    assert transport.calls[1]["model"] == "gemini-4-hydrogen"
    # Step 2 must pass circuit specSchema inside the Envelope schema
    assert "components" in transport.calls[1]["json_schema"]["properties"]["spec"]["properties"]


def test_snap_routes_low_confidence_or_unknown_to_generic_without_extract():
    transport = FakeTransport(
        [
            json.dumps(
                {
                    "domain": "circuit",
                    "confidence": 0.41,
                    "short_description": "Blurry sketch that looks like a food web",
                }
            )
        ]
    )
    req = SnapRequest(image_base64=TINY_PNG_B64, language="en")
    env = snap_with_gemini(req, _live_settings(), transport=transport)

    assert env.domain == "generic"
    assert len(transport.calls) == 1
    assert "confidence 0.41" in env.assumptions[0]


def test_snap_retries_once_on_invalid_schema_and_succeeds():
    bad_envelope = {
        "domain": "circuit",
        "title": "Broken",
        "summary": "Negative resistance violates schema",
        "spec": {
            "components": [
                {"id": "B1", "type": "battery", "voltage": 9},
                {"id": "L1", "type": "bulb", "resistance": -5, "rated_voltage": 6},
            ],
            "connections": [["B1.+", "L1.a"], ["L1.b", "B1.-"]],
        },
        "uncertain": [],
        "assumptions": [],
    }
    fixed_envelope = {
        **bad_envelope,
        "spec": {
            "components": [
                {"id": "B1", "type": "battery", "voltage": 9},
                {"id": "L1", "type": "bulb", "resistance": 10, "rated_voltage": 6},
            ],
            "connections": [["B1.+", "L1.a"], ["L1.b", "B1.-"]],
        },
    }
    transport = FakeTransport(
        [
            json.dumps(
                {"domain": "circuit", "confidence": 0.92, "short_description": "Circuit"}
            ),
            json.dumps(bad_envelope),
            json.dumps(fixed_envelope),
        ]
    )

    env = snap_with_gemini(
        SnapRequest(image_base64=TINY_PNG_B64),
        _live_settings(),
        transport=transport,
    )
    assert env.domain == "circuit"
    assert len(transport.calls) == 3
    # Retry prompt must feed back the validation error
    assert "Validation error:" in str(transport.calls[2]["contents"][-1])


def test_snap_raises_clear_error_after_second_invalid_output():
    transport = FakeTransport(["not-json", "{still-not-json"])
    with pytest.raises(GeminiValidationError, match="failed JSON schema validation after retry"):
        snap_with_gemini(
            SnapRequest(image_base64=TINY_PNG_B64),
            _live_settings(),
            transport=transport,
        )
    assert len(transport.calls) == 2


def test_explain_grounds_prompt_strictly_in_solver_numbers_and_issues():
    transport = FakeTransport(
        [
            json.dumps(
                {
                    "explanation": "Bulb L1 burned out because 9 V exceeded its 6 V rating (OVERVOLTAGE)."
                }
            )
        ]
    )
    env = Envelope(
        domain="circuit",
        title="Overvoltage Bulb",
        summary="9V battery and 6V bulb",
        spec={"components": [], "connections": []},
    )
    req = ExplainRequest(
        envelope=env,
        simulation_result={"metrics": {"totalPowerW": 8.1}},
        issues=[
            SimulationIssue(
                code="OVERVOLTAGE",
                severity="error",
                targetId="L1",
                params={"voltage": 9, "ratedVoltage": 6},
            )
        ],
        language="es",
    )

    res = explain_with_gemini(req, _live_settings(), transport=transport)
    assert res.language == "es"
    assert "OVERVOLTAGE" in res.explanation
    prompt_text = str(transport.calls[0]["contents"][0])
    assert "Use ONLY the provided issue codes and numbers" in prompt_text
    assert "OVERVOLTAGE" in prompt_text
    assert "language 'es'" in prompt_text



def test_ask_accepts_voice_audio_and_returns_validated_patch_ops():
    transport = FakeTransport(
        [
            json.dumps(
                {
                    "action": "patch",
                    "ops": [
                        {
                            "op": "add_component",
                            "component": {
                                "id": "L2",
                                "type": "bulb",
                                "resistance": 10,
                                "rated_voltage": 9,
                            },
                        },
                        {"op": "disconnect", "from": "L1.b", "to": "B1.-"},
                        {"op": "connect", "from": "L1.b", "to": "L2.a"},
                        {"op": "connect", "from": "L2.b", "to": "B1.-"},
                    ],
                    "target_domain": None,
                    "note": "Added second bulb L2 in series.",
                }
            )
        ]
    )
    env = Envelope(
        domain="circuit",
        title="Single Bulb",
        summary="9V battery with 1 bulb",
        spec={
            "components": [
                {"id": "B1", "type": "battery", "voltage": 9},
                {"id": "L1", "type": "bulb", "resistance": 10, "rated_voltage": 9},
            ],
            "connections": [["B1.+", "L1.a"], ["L1.b", "B1.-"]],
        },
    )
    req = AskRequest(
        envelope=env,
        audio_base64=f"data:audio/webm;codecs=opus;base64,{TINY_AUDIO_B64}",
        audio_mime_type="audio/webm;codecs=opus",
        language="en",
    )

    res = ask_with_gemini(req, _live_settings(), transport=transport)
    assert res.action == "patch"
    assert len(res.ops) == 4
    # Audio binary Part must be sent alongside prompt with codec stripped
    assert len(transport.calls[0]["contents"]) == 2
    audio_part = transport.calls[0]["contents"][1]
    assert audio_part.inline_data.mime_type == "audio/webm"


def test_ask_retries_once_on_invalid_patch_op_for_equation():
    bad_reply = json.dumps(
        {
            "action": "patch",
            "ops": [{"op": "add_component", "component": {"id": "B2"}}],
            "note": "Wrong domain op",
        }
    )
    good_reply = json.dumps(
        {
            "action": "patch",
            "ops": [{"op": "set_param", "name": "R", "value": 25}],
            "note": "Set R to 25 Ohms.",
        }
    )
    transport = FakeTransport([bad_reply, good_reply])
    eq_env = Envelope(
        domain="equation",
        title="Ohm's Law",
        summary="I = V / R",
        spec={
            "formula": "V / R",
            "outputVar": "I",
            "xVar": "V",
            "xRange": [0, 12],
            "sliderVar": "R",
            "variables": [{"name": "R", "value": 10, "min": 1, "max": 50}],
        },
    )

    res = ask_with_gemini(
        AskRequest(envelope=eq_env, question_text="What if R is 25?", language="en"),
        _live_settings(),
        transport=transport,
    )
    assert res.ops == [{"op": "set_param", "name": "R", "value": 25}]
    assert len(transport.calls) == 2


def test_ask_rejects_empty_add_component_object_and_retries():
    empty_comp_reply = json.dumps(
        {
            "action": "patch",
            "ops": [{"op": "add_component", "component": {}}],
            "note": "Empty component bug",
        }
    )
    fixed_reply = json.dumps(
        {
            "action": "patch",
            "ops": [
                {
                    "op": "add_component",
                    "component": {
                        "id": "L2",
                        "type": "bulb",
                        "resistance": 10,
                        "rated_voltage": 9,
                    },
                },
                {"op": "disconnect", "from": "L1.b", "to": "B1.-"},
                {"op": "connect", "from": "L1.b", "to": "L2.a"},
                {"op": "connect", "from": "L2.b", "to": "B1.-"},
            ],
            "note": "Added L2 in series.",
        }
    )
    transport = FakeTransport([empty_comp_reply, fixed_reply])
    env = Envelope(
        domain="circuit",
        title="Single Bulb",
        summary="9V battery with 1 bulb",
        spec={
            "components": [
                {"id": "B1", "type": "battery", "voltage": 9},
                {"id": "L1", "type": "bulb", "resistance": 10, "rated_voltage": 9},
            ],
            "connections": [["B1.+", "L1.a"], ["L1.b", "B1.-"]],
        },
    )

    res = ask_with_gemini(
        AskRequest(envelope=env, question_text="What if I add a second bulb?"),
        _live_settings(),
        transport=transport,
    )
    assert len(transport.calls) == 2
    assert res.ops[0]["component"]["id"] == "L2"
