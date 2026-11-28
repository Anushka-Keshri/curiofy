"""Tests for Milestone 1 FastAPI routes, schema validation, and MOCK_GEMINI mode."""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_reports_mock_mode_and_circuit_schema():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["mock_gemini"] is True
    assert "circuit" in body["registered_schemas"]
    assert "equation" in body["registered_schemas"]
    assert "pendulum" in body["registered_schemas"]
    assert "projectile" in body["registered_schemas"]
    assert "ecosystem" in body["registered_schemas"]
    assert "waves" in body["registered_schemas"]
    assert body["models"]["runtime"] == "gemini-4-hydrogen"
    assert body["models"]["codegen"] == "gemini-4-neon"


def test_snap_returns_validated_fixture_envelopes():
    fixtures_res = client.get("/api/fixtures")
    assert fixtures_res.status_code == 200
    fixtures = fixtures_res.json()["fixtures"]
    assert len(fixtures) >= 14

    for name in fixtures:
        snap_res = client.post("/api/snap", json={"fixture": name})
        assert snap_res.status_code == 200, f"Fixture {name} failed: {snap_res.text}"
        env = snap_res.json()
        assert env["domain"] in (
            "circuit",
            "equation",
            "pendulum",
            "projectile",
            "ecosystem",
            "waves",
            "generic",
        )
        assert isinstance(env["spec"], dict)


def test_ask_returns_schema_valid_patch_ops_in_mock_mode():
    env = client.post("/api/snap", json={"fixture": "circuit-single-bulb"}).json()
    res = client.post(
        "/api/ask",
        json={"envelope": env, "question_text": "what if I add a second bulb?"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["action"] == "patch"
    assert any(op["op"] == "add_component" for op in body["ops"])

    eq_env = client.post("/api/snap", json={"fixture": "equation-ohms-law"}).json()
    eq_res = client.post(
        "/api/ask",
        json={"envelope": eq_env, "question_text": "What if R is 25?"},
    )
    assert eq_res.status_code == 200
    eq_body = eq_res.json()
    assert eq_body["action"] == "patch"
    assert eq_body["ops"] == [{"op": "set_param", "name": "R", "value": 25.0}]


def test_explain_uses_provided_issue_codes_in_mock_mode():
    env = client.post("/api/snap", json={"fixture": "circuit-overvoltage"}).json()
    res = client.post(
        "/api/explain",
        json={
            "envelope": env,
            "simulation_result": {"metrics": {"totalPowerW": 8.1}},
            "issues": [
                {
                    "code": "OVERVOLTAGE",
                    "severity": "error",
                    "targetId": "L1",
                    "params": {"voltage": 9, "ratedVoltage": 6},
                }
            ],
            "language": "en",
        },
    )
    assert res.status_code == 200
    text = res.json()["explanation"]
    assert "OVERVOLTAGE" in text
    assert "L1" in text


def test_moments_create_and_list():
    env = client.post("/api/snap", json={"fixture": "circuit-series"}).json()
    created = client.post(
        "/api/moments",
        json={"session": "class-101", "envelope": env, "explanation": "Series drops half"},
    )
    assert created.status_code == 200
    listed = client.get("/api/moments", params={"session": "class-101"})
    assert listed.status_code == 200
    assert len(listed.json()) >= 1
    assert listed.json()[-1]["envelope"]["title"] == "Two Bulbs in Series"



def test_teacher_mode_shared_simulation_publish_and_poll():
    session = "class-share-101"
    initial = client.get(f"/api/sessions/{session}/shared")
    assert initial.status_code == 200
    assert initial.json() is None

    env = client.post("/api/snap", json={"fixture": "ecosystem-lotka-volterra"}).json()
    pub = client.post(
        f"/api/sessions/{session}/shared",
        json={"envelope": env, "explanation": "Watch prey lead predators."},
    )
    assert pub.status_code == 200
    assert pub.json()["version"] == 1

    fetched = client.get(f"/api/sessions/{session}/shared")
    assert fetched.status_code == 200
    assert fetched.json()["envelope"]["domain"] == "ecosystem"
    assert fetched.json()["version"] == 1


def test_transcribe_endpoint_returns_transcript_in_mock_mode():
    res = client.post(
        "/api/transcribe",
        json={
            "audio_base64": "data:audio/webm;base64,ZmFrZQ==",
            "audio_mime_type": "audio/webm",
            "language": "en",
        },
    )
    assert res.status_code == 200
    assert len(res.json()["transcript"]) > 5
