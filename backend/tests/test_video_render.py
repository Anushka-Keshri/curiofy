"""Tests for Milestone 9: Manim fixed templates, parameter validation, timeout CLI, and /video route."""

import json
from pathlib import Path
import sys
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import app
from app.models import Envelope, MomentRecord
from app.video_service import pick_video_template, plan_video_render

# Import video-worker modules directly to verify template schemas & command builder
WORKER_DIR = Path(__file__).resolve().parents[2] / "video-worker"
if str(WORKER_DIR) not in sys.path:
    sys.path.insert(0, str(WORKER_DIR))

from render_job import build_manim_command  # noqa: E402
from templates.params import validate_template_params  # noqa: E402

client = TestClient(app)


def test_template_picker_uses_plugin_video_template_and_skips_generic():
    assert pick_video_template("circuit") == "circuit_basic"
    assert pick_video_template("pendulum") == "pendulum_motion"
    assert pick_video_template("equation") == "equation_sweep"
    assert pick_video_template("generic") is None
    assert pick_video_template("unknown") is None


def test_video_worker_validates_strict_params_and_builds_low_quality_cmd(tmp_path: Path):
    valid = validate_template_params(
        "circuit_basic",
        {
            "mode": "series",
            "title": "Two Bulbs in Series",
            "battery_voltage": 9,
            "bulb_count": 2,
            "bulb_voltage": 4.5,
            "current_a": 0.45,
            "fault_code": "",
            "caption": "Each bulb gets 4.5V.",
        },
    )
    assert valid.mode == "series"

    with pytest.raises(ValueError, match="Unsupported video template"):
        validate_template_params("exec_arbitrary_code", {})

    with pytest.raises(Exception):
        # Negative length violates pendulum schema
        validate_template_params(
            "pendulum_motion",
            {
                "title": "Bad",
                "length_m": -1.0,
                "gravity": 9.81,
                "damping": 0,
                "initial_angle_deg": 10,
                "period_s": 2.0,
                "caption": "Bad length",
            },
        )

    cmd = build_manim_command("pendulum_motion", tmp_path)
    assert cmd[0] == "manim"
    assert "-ql" in cmd
    assert "--disable_caching" in cmd
    assert cmd[-1] == "PendulumMotionScene"


def test_video_plan_with_stubbed_gemini_fills_only_validated_params():
    class FakeTransport:
        def __init__(self) -> None:
            self.calls = 0

        def generate_json(self, **kwargs) -> str:
            self.calls += 1
            return json.dumps(
                {
                    "title": "Pendulum Motion",
                    "length_m": 1.0,
                    "gravity": 9.81,
                    "damping": 0.0,
                    "initial_angle_deg": 20.0,
                    "period_s": 2.01,
                    "caption": "Undamped period is about 2.01 seconds.",
                }
            )

    moment = MomentRecord(
        id="m-pend",
        created_at="2026-11-28T07:30:00+00:00",
        session="s1",
        envelope=Envelope(
            domain="pendulum",
            title="Simple Pendulum",
            summary="1m pendulum",
            spec={"length": 1.0, "mass": 1.0, "gravity": 9.81, "damping": 0, "initial_angle_deg": 20},
        ),
    )
    planned = plan_video_render(
        moment,
        Settings(mock_gemini=False, gemini_api_key="k"),
        transport=FakeTransport(),
    )
    assert planned is not None
    template, params = planned
    assert template == "pendulum_motion"
    assert params["period_s"] == 2.01


def test_video_endpoint_renders_for_plugin_and_skips_generic():
    # 1. Built-in circuit moment -> renders MP4 via fixed circuit_basic template
    c_env = client.post("/api/snap", json={"fixture": "circuit-overvoltage"}).json()
    c_mom = client.post(
        "/api/moments",
        json={"session": "vid-s1", "envelope": c_env, "explanation": "OVERVOLTAGE on L1"},
    ).json()

    v_res = client.post(f"/api/moments/{c_mom['id']}/video")
    assert v_res.status_code == 200
    rev = v_res.json()["revision"]
    assert rev["video_template"] == "circuit_basic"
    assert rev["video_params"]["mode"] == "fault"
    assert rev["video_params"]["fault_code"] == "OVERVOLTAGE"
    assert rev["video_url"].endswith("recap.mp4")

    mp4 = client.get(rev["video_url"])
    assert mp4.status_code == 200
    assert mp4.headers["content-type"] == "video/mp4"
    assert b"ftyp" in mp4.content

    # 2. Generic moment -> returns 400 (no video for generic moments)
    g_env = client.post("/api/snap", json={"fixture": "generic-food-web"}).json()
    g_mom = client.post(
        "/api/moments", json={"session": "vid-s1", "envelope": g_env}
    ).json()
    g_res = client.post(f"/api/moments/{g_mom['id']}/video")
    assert g_res.status_code == 400
    assert "generic" in g_res.json()["detail"].lower()

