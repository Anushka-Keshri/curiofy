"""
Parameterized Manim video template decision, Gemini param filling, and render dispatch.

Core safety rule: never generate or execute model-written Manim code.
A decision step selects a fixed template from the plugin's videoTemplate,
Gemini only fills validated JSON parameters, and generic moments omit video.
"""

import json
import math
from pathlib import Path
import shutil
import subprocess
import tempfile
from typing import Any
import httpx
from jsonschema import validate

from app.config import REPO_ROOT, Settings
from app.gemini_client import (
    GeminiTransport,
    GoogleGenAITransport,
    generate_validated_json,
)
from app.models import MomentRecord
from app.schemas import load_plugin_schemas
from app.storage import MediaStore

VIDEO_WORKER_DIR = REPO_ROOT / "video-worker"
RENDER_TIMEOUT_S = 90

TEMPLATE_PARAM_SCHEMAS: dict[str, dict[str, Any]] = {
    "circuit_basic": {
        "type": "object",
        "required": [
            "mode",
            "title",
            "battery_voltage",
            "bulb_count",
            "bulb_voltage",
            "current_a",
            "fault_code",
            "caption",
        ],
        "additionalProperties": False,
        "properties": {
            "mode": {"type": "string", "enum": ["series", "parallel", "fault"]},
            "title": {"type": "string", "minLength": 1, "maxLength": 80},
            "battery_voltage": {"type": "number", "minimum": -1000, "maximum": 1000},
            "bulb_count": {"type": "integer", "minimum": 1, "maximum": 4},
            "bulb_voltage": {"type": "number", "minimum": 0, "maximum": 1000},
            "current_a": {"type": "number", "minimum": 0, "maximum": 100000},
            "fault_code": {"type": "string", "maxLength": 40},
            "caption": {"type": "string", "minLength": 1, "maxLength": 180},
        },
    },
    "pendulum_motion": {
        "type": "object",
        "required": [
            "title",
            "length_m",
            "gravity",
            "damping",
            "initial_angle_deg",
            "period_s",
            "caption",
        ],
        "additionalProperties": False,
        "properties": {
            "title": {"type": "string", "minLength": 1, "maxLength": 80},
            "length_m": {"type": "number", "exclusiveMinimum": 0, "maximum": 50},
            "gravity": {"type": "number", "exclusiveMinimum": 0, "maximum": 100},
            "damping": {"type": "number", "minimum": 0, "maximum": 5},
            "initial_angle_deg": {"type": "number", "minimum": -170, "maximum": 170},
            "period_s": {"type": "number", "exclusiveMinimum": 0, "maximum": 60},
            "caption": {"type": "string", "minLength": 1, "maxLength": 180},
        },
    },
    "equation_sweep": {
        "type": "object",
        "required": [
            "title",
            "formula_label",
            "x_label",
            "y_label",
            "x_min",
            "x_max",
            "y_min",
            "y_max",
            "points",
            "caption",
        ],
        "additionalProperties": False,
        "properties": {
            "title": {"type": "string", "minLength": 1, "maxLength": 80},
            "formula_label": {"type": "string", "minLength": 1, "maxLength": 80},
            "x_label": {"type": "string", "maxLength": 24},
            "y_label": {"type": "string", "maxLength": 24},
            "x_min": {"type": "number"},
            "x_max": {"type": "number"},
            "y_min": {"type": "number"},
            "y_max": {"type": "number"},
            "points": {
                "type": "array",
                "minItems": 2,
                "maxItems": 120,
                "items": {
                    "type": "array",
                    "minItems": 2,
                    "maxItems": 2,
                    "items": {"type": "number"},
                },
            },
            "caption": {"type": "string", "minLength": 1, "maxLength": 180},
        },
    },
    "population_curve": {
        "type": "object",
        "required": ["title", "prey_label", "predator_label", "alpha", "beta", "gamma", "caption"],
        "additionalProperties": False,
        "properties": {
            "title": {"type": "string", "minLength": 1, "maxLength": 80},
            "prey_label": {"type": "string", "maxLength": 24},
            "predator_label": {"type": "string", "maxLength": 24},
            "alpha": {"type": "number", "exclusiveMinimum": 0, "maximum": 5},
            "beta": {"type": "number", "exclusiveMinimum": 0, "maximum": 2},
            "gamma": {"type": "number", "exclusiveMinimum": 0, "maximum": 5},
            "caption": {"type": "string", "minLength": 1, "maxLength": 180},
        },
    },
}


def pick_video_template(domain: str) -> str | None:
    """Return fixed Manim template name for a registered plugin, or None for generic."""
    if domain == "generic":
        return None
    schema_doc = load_plugin_schemas().get(domain)
    if not schema_doc:
        return None
    template = schema_doc.get("videoTemplate")
    return template if template in TEMPLATE_PARAM_SCHEMAS else None


def _deterministic_params(template: str, moment: MomentRecord) -> dict[str, Any]:
    spec = moment.envelope.spec
    title = moment.envelope.title[:80]
    caption = (moment.explanation or moment.envelope.summary)[:175]

    if template == "circuit_basic":
        comps = spec.get("components", [])
        conns = spec.get("connections", [])
        bat = next((c for c in comps if c.get("type") == "battery"), {"voltage": 9})
        bulbs = [c for c in comps if c.get("type") == "bulb"]
        switches = [c for c in comps if c.get("type") == "switch"]
        v_bat = float(bat.get("voltage", 9))

        # Infer series, parallel, or fault mode cleanly from spec
        fault = ""
        if any(len(e) == 2 and {"B1.+", "B1.-"} == set(e) for e in conns):
            fault = "SHORT_CIRCUIT"
        elif any(not s.get("closed", True) for s in switches):
            fault = "OPEN_CIRCUIT"
        elif any(v_bat > float(b.get("rated_voltage", 9)) + 0.01 for b in bulbs) and len(bulbs) == 1:
            fault = "OVERVOLTAGE"

        if fault:
            mode = "fault"
        elif len(bulbs) >= 2 and sum(1 for e in conns if "B1.+" in e) >= 2:
            mode = "parallel"
        else:
            mode = "series"

        bulb_count = max(1, min(4, len(bulbs) or 1))
        r_each = float(bulbs[0].get("resistance", 10)) if bulbs else 10.0
        bulb_v = round(v_bat / bulb_count if mode == "series" else v_bat, 2)
        current_a = round(
            0.0
            if fault == "OPEN_CIRCUIT"
            else (v_bat / (r_each * bulb_count) if mode == "series" else (v_bat / r_each) * bulb_count),
            2,
        )
        return {
            "mode": mode,
            "title": title,
            "battery_voltage": v_bat,
            "bulb_count": bulb_count,
            "bulb_voltage": max(0.0, bulb_v),
            "current_a": max(0.0, current_a),
            "fault_code": fault,
            "caption": caption,
        }

    if template == "pendulum_motion":
        length_m = max(0.1, float(spec.get("length", 1.0)))
        gravity = max(0.1, float(spec.get("gravity", 9.81)))
        period_s = round(2 * math.pi * math.sqrt(length_m / gravity), 2)
        return {
            "title": title,
            "length_m": length_m,
            "gravity": gravity,
            "damping": max(0.0, float(spec.get("damping", 0.0))),
            "initial_angle_deg": float(spec.get("initial_angle_deg", 20.0)),
            "period_s": period_s,
            "caption": caption,
        }

    if template == "equation_sweep":
        x_range = spec.get("xRange", [0, 12])
        x_min, x_max = float(x_range[0]), float(x_range[1])
        pts = [[round(x_min + (x_max - x_min) * i / 10, 2), round(0.1 * i, 2)] for i in range(11)]
        return {
            "title": title,
            "formula_label": f"{spec.get('outputVar', 'y')} = {spec.get('formula', 'x')}",
            "x_label": str(spec.get("xVar", "x"))[:24],
            "y_label": str(spec.get("outputVar", "y"))[:24],
            "x_min": x_min,
            "x_max": x_max,
            "y_min": 0.0,
            "y_max": 1.2,
            "points": pts,
            "caption": caption,
        }

    return {
        "title": title,
        "prey_label": "Prey",
        "predator_label": "Predators",
        "alpha": float(spec.get("alpha", 0.8)),
        "beta": float(spec.get("beta", 0.04)),
        "gamma": float(spec.get("gamma", 0.5)),
        "caption": caption,
    }


def plan_video_render(
    moment: MomentRecord,
    settings: Settings,
    transport: GeminiTransport | None = None,
) -> tuple[str, dict[str, Any]] | None:
    """Pick fixed template from plugin's videoTemplate and fill validated parameters."""
    template = pick_video_template(moment.envelope.domain)
    if template is None:
        return None

    schema = TEMPLATE_PARAM_SCHEMAS[template]
    if settings.mock_gemini and transport is None:
        params = _deterministic_params(template, moment)
        validate(instance=params, schema=schema)
        return template, params

    client = transport or GoogleGenAITransport(settings.gemini_api_key)
    prompt = (
        f"Fill ONLY the validated JSON parameters for the fixed Manim template '{template}'.\n"
        f"Moment Envelope:\n{json.dumps(moment.envelope.model_dump(), indent=2)}\n\n"
        f"Solver explanation:\n{moment.explanation or '(none)'}\n\n"
        "Do NOT write Python or Manim code. Return ONLY JSON matching the schema."
    )
    params = generate_validated_json(
        transport=client,
        model=settings.gemini_model_runtime,
        contents=[prompt],
        json_schema=schema,
        system_instruction=(
            "You populate validated numeric/text parameters for fixed Manim video templates. "
            "Output strict JSON matching the schema."
        ),
        temperature=0.1,
    )
    validate(instance=params, schema=schema)
    return template, params


def _minimal_placeholder_mp4() -> bytes:
    """Tiny valid ISO-BMFF ftyp+moov MP4 header for mock/offline preview storage."""
    ftyp = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom"
    moov = b"\x00\x00\x00\x08moov"
    return ftyp + moov


def dispatch_video_render(
    moment: MomentRecord,
    template: str,
    params: dict[str, Any],
    settings: Settings,
    media_store: MediaStore,
    http_client: httpx.Client | None = None,
) -> tuple[str | None, str]:
    """
    Execute the parameterized Manim render via Cloud Run Job, local manim -ql,
    or mock preview storage. Returns (video_url_or_none, status).
    """
    validate(instance=params, schema=TEMPLATE_PARAM_SCHEMAS[template])
    rel_path = f"moments/{moment.id}/recap.mp4"

    # 1. Production path: trigger dedicated Cloud Run Job (manim + ffmpeg + fonts)
    if not settings.mock_gemini and settings.manim_cloud_run_job and settings.gcp_project_id:
        output_uri = f"gs://{settings.gcs_bucket}/{rel_path}" if settings.gcs_bucket else ""
        run_url = (
            f"https://run.googleapis.com/v2/projects/{settings.gcp_project_id}"
            f"/locations/{settings.gcp_region}/jobs/{settings.manim_cloud_run_job}:run"
        )
        payload = {
            "overrides": {
                "containerOverrides": [
                    {
                        "env": [
                            {"name": "CURIOFY_MOMENT_ID", "value": moment.id},
                            {"name": "CURIOFY_TEMPLATE", "value": template},
                            {"name": "CURIOFY_PARAMS_JSON", "value": json.dumps(params)},
                            {"name": "CURIOFY_OUTPUT_URI", "value": output_uri},
                        ]
                    }
                ]
            }
        }
        import google.auth
        import google.auth.transport.requests

        creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
        creds.refresh(google.auth.transport.requests.Request())
        headers = {"Authorization": f"Bearer {creds.token}"}

        close_http = http_client is None
        client = http_client or httpx.Client(timeout=15.0)
        try:
            res = client.post(run_url, json=payload, headers=headers)
            res.raise_for_status()
        finally:
            if close_http:
                client.close()

        expected_url = (
            f"https://storage.googleapis.com/{settings.gcs_bucket}/{rel_path}"
            if settings.gcs_bucket
            else None
        )
        return expected_url, "rendering"

    # 2. Local Manim subprocess (low quality -ql, strict timeout) when installed
    if not settings.mock_gemini and shutil.which("manim"):
        with tempfile.TemporaryDirectory(prefix="curiofy-vid-") as tmp:
            out_mp4 = Path(tmp) / "recap.mp4"
            subprocess.run(
                [
                    "python3",
                    str(VIDEO_WORKER_DIR / "render_job.py"),
                    "--moment-id",
                    moment.id,
                    "--template",
                    template,
                    "--params-json",
                    json.dumps(params),
                    "--output-uri",
                    str(out_mp4),
                    "--timeout",
                    str(RENDER_TIMEOUT_S),
                ],
                check=True,
                timeout=RENDER_TIMEOUT_S + 10,
            )
            url = media_store.save_bytes(rel_path, out_mp4.read_bytes(), "video/mp4")
            return url, "ready"

    # 3. Mock / offline preview fallback
    url = media_store.save_bytes(rel_path, _minimal_placeholder_mp4(), "video/mp4")
    return url, "ready-mock"

