"""Tests for Milestone 8: persistence, Meet transcript alignment, Cloud TTS, and Revision Lab."""

import base64
from datetime import datetime, timedelta, timezone
from pathlib import Path
import httpx
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import app
from app.meet_transcript import (
    TranscriptEntry,
    align_transcript_to_timestamp,
    fetch_meet_transcript_entries,
)
from app.models import Envelope, MomentRecord
from app.storage import LocalMediaStore, LocalMomentStore
from app.tts import resolve_tts_language, synthesize_recap_audio

client = TestClient(app)
TINY_PNG = base64.b64encode(b"\x89PNG\r\n\x1a\nrevision-test").decode("ascii")


def test_local_moment_store_persists_to_disk_and_reloads(tmp_path: Path):
    db_file = tmp_path / "moments.json"
    store1 = LocalMomentStore(db_file)
    rec = MomentRecord(
        id="m-1",
        created_at="2026-11-28T07:00:00+00:00",
        session="phys-201",
        envelope=Envelope(
            domain="circuit",
            title="Series Bulbs",
            summary="Two bulbs in series",
            spec={"components": [], "connections": []},
        ),
    )
    store1.save(rec)

    store2 = LocalMomentStore(db_file)
    loaded = store2.get("m-1")
    assert loaded is not None
    assert loaded.envelope.title == "Series Bulbs"
    assert len(store2.list_by_session("phys-201")) == 1

    media = LocalMediaStore(tmp_path / "media")
    url = media.save_bytes("moments/m-1/snap.png", b"pngdata", "image/png")
    assert url == "/api/media/moments/m-1/snap.png"
    fetched = media.read_local("moments/m-1/snap.png")
    assert fetched == (b"pngdata", "image/png")


def test_meet_transcript_fetch_and_timestamp_alignment():
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.endswith("/conferenceRecords"):
            return httpx.Response(
                200, json={"conferenceRecords": [{"name": "conferenceRecords/rec-1"}]}
            )
        if path.endswith("/transcripts"):
            return httpx.Response(
                200,
                json={
                    "transcripts": [
                        {"name": "conferenceRecords/rec-1/transcripts/tr-1"}
                    ]
                },
            )
        if path.endswith("/entries"):
            return httpx.Response(
                200,
                json={
                    "transcriptEntries": [
                        {
                            "text": "Earlier attendance check.",
                            "startTime": "2026-11-28T07:00:00Z",
                            "endTime": "2026-11-28T07:00:10Z",
                        },
                        {
                            "text": "Notice each series bulb gets half the voltage.",
                            "startTime": "2026-11-28T07:10:05Z",
                            "endTime": "2026-11-28T07:10:15Z",
                        },
                        {
                            "text": "That lowers brightness to one quarter.",
                            "startTime": "2026-11-28T07:10:30Z",
                            "endTime": "2026-11-28T07:10:40Z",
                        },
                    ]
                },
            )
        return httpx.Response(404)

    with httpx.Client(transport=httpx.MockTransport(handler)) as mock_http:
        entries, warn = fetch_meet_transcript_entries(
            "abc-defg-hij", "fake-token", http_client=mock_http
        )

    assert warn is None
    assert len(entries) == 3

    excerpt, matched = align_transcript_to_timestamp(
        entries, "2026-11-28T07:10:20Z", window_seconds=90
    )
    assert len(matched) == 2
    assert "half the voltage" in excerpt
    assert "attendance check" not in excerpt


def test_tts_language_mapping_and_cloud_tts_client():
    assert resolve_tts_language("en") == "en-US"
    assert resolve_tts_language("es") == "es-ES"
    assert resolve_tts_language("hi") == "hi-IN"

    class FakeTTSResponse:
        audio_content = b"ID3-fake-mp3-bytes"

    class FakeTTSClient:
        def __init__(self) -> None:
            self.called = False

        def synthesize_speech(self, **kwargs):
            self.called = True
            assert kwargs["voice"].language_code == "es-ES"
            return FakeTTSResponse()

    fake_tts = FakeTTSClient()
    data, mime, provider = synthesize_recap_audio(
        "Resumen de la clase.",
        "es",
        Settings(mock_gemini=False),
        tts_client=fake_tts,
    )
    assert fake_tts.called
    assert data == b"ID3-fake-mp3-bytes"
    assert mime == "audio/mpeg"
    assert provider == "google-cloud-tts"


def test_revision_lab_end_to_end_with_image_transcript_and_audio():
    env = client.post("/api/snap", json={"fixture": "circuit-series"}).json()
    created = client.post(
        "/api/moments",
        json={
            "session": "rev-test-session",
            "envelope": env,
            "explanation": "Each bulb receives 4.5 V.",
            "image_base64": f"data:image/png;base64,{TINY_PNG}",
            "image_mime_type": "image/png",
        },
    )
    assert created.status_code == 200
    moment = created.json()
    assert moment["image_url"].startswith("/api/media/moments/")

    # Stored image is retrievable via /api/media
    img_res = client.get(moment["image_url"])
    assert img_res.status_code == 200
    assert img_res.content.startswith(b"\x89PNG")

    now = datetime.now(timezone.utc)
    rev_res = client.post(
        f"/api/moments/{moment['id']}/revision",
        json={
            "language": "en",
            "teacher_note": "Remember Ohm's law V = I * R.",
            "transcript_entries": [
                {
                    "text": "When two identical bulbs are in series they divide voltage.",
                    "startTime": (now - timedelta(seconds=15)).isoformat(),
                    "endTime": (now + timedelta(seconds=5)).isoformat(),
                }
            ],
        },
    )
    assert rev_res.status_code == 200
    updated = rev_res.json()
    rev = updated["revision"]
    assert rev is not None
    assert len(rev["questions"]) == 3
    for q in rev["questions"]:
        assert len(q["options"]) == 4
        assert q["answer"] in q["options"]
        assert q["explanation"]
    assert "divide voltage" in rev["aligned_transcript"]
    assert "Ohm's law" in rev["recap"]

    # Spoken audio is stored and playable via audio_url
    audio_res = client.get(rev["audio_url"])
    assert audio_res.status_code == 200
    assert len(audio_res.content) > 44

