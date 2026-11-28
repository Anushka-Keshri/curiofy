"""Tests for Milestone 7 generic sandbox HTML hardening, Gemini codegen, and mock retry flow."""

import base64
import json
from typing import Any
from fastapi.testclient import TestClient

from app.config import Settings
from app.generic_sim import generate_generic_sim_with_gemini, harden_sandbox_html
from app.main import app
from app.models import Envelope, GenericSimRequest

client = TestClient(app)
TINY_AUDIO_B64 = base64.b64encode(b"fake-audio-bytes").decode("ascii")


class FakeCodegenTransport:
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
        max_output_tokens: int = 6144,
    ) -> str:
        self.calls.append(
            {
                "model": model,
                "contents": contents,
                "json_schema": json_schema,
                "system_instruction": system_instruction,
                "temperature": temperature,
                "max_output_tokens": max_output_tokens,
            }
        )
        return self._responses.pop(0)


def test_harden_sandbox_html_strips_external_refs_and_enforces_csp_and_disclaimer():
    unsafe = """<!doctype html>
    <html>
      <head>
        <script src="https://cdn.example.com/lib.js"></script>
        <link rel="stylesheet" href="https://cdn.example.com/style.css" />
        <style>@import url('https://fonts.googleapis.com/css'); body { margin: 0; }</style>
      </head>
      <body><canvas id="c"></canvas><script>console.log('inline ok');</script></body>
    </html>"""

    hardened = harden_sandbox_html(unsafe)
    assert "cdn.example.com" not in hardened
    assert "fonts.googleapis.com" not in hardened
    assert "default-src 'none'" in hardened
    assert "img-src data: blob:" in hardened
    assert "AI-generated simulation, not verified" not in hardened
    assert 'type: "error"' in hardened
    assert "securitypolicyviolation" in hardened
    assert "__curiofyReadySent" in hardened
    assert "console.log('inline ok');" in hardened


def test_harden_sandbox_html_injects_ready_fallback_before_final_body_tag():
    html = (
        "<!doctype html><html><head></head><body>"
        '<canvas id="c"></canvas><script>var s = "</body>";</script>'
        "</body></html>"
    )
    hardened = harden_sandbox_html(html)
    assert hardened.index('var s = "</body>";') < hardened.index("finalizeReady")
    assert hardened.index("finalizeReady") < hardened.lower().rfind("</body>")


def test_generic_sim_uses_codegen_model_and_supports_voice_and_error_retry():
    valid_html = (
        "<!doctype html><html><head><title>Ray Diagram</title></head>"
        "<body><p>AI-generated simulation, not verified</p>"
        "<p>Governing Equations: 1/f = 1/do + 1/di</p><canvas></canvas>"
        "<script>window.parent.postMessage({type:'ready'},'*');</script></body></html>"
    )
    transport = FakeCodegenTransport([json.dumps({"html": valid_html})])
    settings = Settings(
        mock_gemini=False,
        gemini_api_key="test-key",
        gemini_model_runtime="gemini-4-hydrogen",
        gemini_model_codegen="gemini-4-neon",
    )

    env = Envelope(
        domain="generic",
        title="Converging Lens Ray Diagram",
        summary="Convex lens ray optics",
        spec={"topic": "ray_diagram"},
    )
    req = GenericSimRequest(
        envelope=env,
        previous_code="<html>broken</html>",
        error_message="ReferenceError: ctx is not defined",
        audio_base64=f"data:audio/webm;codecs=opus;base64,{TINY_AUDIO_B64}",
        audio_mime_type="audio/webm;codecs=opus",
        language="en",
    )

    res = generate_generic_sim_with_gemini(req, settings, transport=transport)
    assert transport.calls[0]["model"] == "gemini-4-neon"
    prompt_str = str(transport.calls[0]["contents"][0])
    assert "ReferenceError: ctx is not defined" in prompt_str
    assert "<html>broken</html>" in prompt_str
    assert len(transport.calls[0]["contents"]) == 2
    assert "default-src 'none'" in res.html


def test_mock_generic_sim_serves_food_web_ray_diagram_and_crash_retry():
    fw_env = client.post("/api/snap", json={"fixture": "generic-food-web"}).json()
    fw_res = client.post("/api/generic-sim", json={"envelope": fw_env, "language": "en"})
    assert fw_res.status_code == 200
    fw_html = fw_res.json()["html"]
    assert "Lotka" in fw_html
    assert "default-src 'none'" in fw_html

    ray_env = client.post("/api/snap", json={"fixture": "generic-ray-diagram"}).json()
    ray_res = client.post("/api/generic-sim", json={"envelope": ray_env, "language": "en"})
    assert ray_res.status_code == 200
    assert "1/f = 1/d_o + 1/d_i" in ray_res.json()["html"]

    # Crash simulation: attempt 1 throws, retry with error_message returns fixed HTML
    crash_res = client.post(
        "/api/generic-sim",
        json={"envelope": fw_env, "question": "simulate a crash", "language": "en"},
    )
    assert "throw new Error" in crash_res.json()["html"]

    retry_res = client.post(
        "/api/generic-sim",
        json={
            "envelope": fw_env,
            "question": "simulate a crash",
            "previous_code": crash_res.json()["html"],
            "error_message": "Simulated sandbox runtime error on first attempt",
            "language": "en",
        },
    )
    assert "throw new Error" not in retry_res.json()["html"]
    assert "Lotka" in retry_res.json()["html"]


def test_generic_sim_falls_back_to_runtime_model_on_504_deadline_exceeded():
    valid_html = (
        "<!doctype html><html><head><title>Food Web</title></head>"
        "<body><p>AI-generated simulation, not verified</p><canvas></canvas>"
        "<script>window.parent.postMessage({type:'ready'},'*');</script></body></html>"
    )

    class FlakyTransport(FakeCodegenTransport):
        def generate_json(self, **kwargs: Any) -> str:
            self.calls.append(kwargs)
            if len(self.calls) == 1:
                raise RuntimeError("504 DEADLINE_EXCEEDED. Deadline expired before operation could complete.")
            return json.dumps({"html": valid_html})

    transport = FlakyTransport([])
    settings = Settings(
        mock_gemini=False,
        gemini_api_key="test-key",
        gemini_model_runtime="gemini-4-hydrogen",
        gemini_model_codegen="gemini-4-neon",
    )
    req = GenericSimRequest(
        envelope=Envelope(domain="generic", title="Forest Food Web", summary="Predator-prey", spec={}),
        language="en",
    )
    res = generate_generic_sim_with_gemini(req, settings, transport=transport)
    assert [c["model"] for c in transport.calls] == ["gemini-4-neon", "gemini-4-hydrogen"]
    assert "default-src 'none'" in res.html

