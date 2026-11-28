"""FastAPI routes for persisted moments, GCS media, Meet transcripts, and Revision Lab."""

from datetime import datetime, timezone
from uuid import uuid4
from fastapi import APIRouter, HTTPException, Query, Response

from app.config import get_settings
from app.gemini_client import GeminiConfigError, GeminiValidationError
from app.gemini_service import decode_base64_payload
from app.meet_transcript import (
    TranscriptEntry,
    align_transcript_to_timestamp,
    fetch_meet_transcript_entries,
)
from app.models import (
    MomentCreate,
    MomentRecord,
    RevisionGenerateRequest,
    RevisionLabData,
)
from app.revision_service import generate_revision_content
from app.storage import get_media_store, get_moment_store
from app.tts import synthesize_recap_audio
from app.video_service import dispatch_video_render, plan_video_render

router = APIRouter()


def _ext_for_mime(mime: str) -> str:
    clean = mime.split(";", 1)[0].strip().lower()
    if clean == "image/jpeg":
        return "jpg"
    if clean == "image/webp":
        return "webp"
    if clean == "audio/mpeg":
        return "mp3"
    if clean == "audio/wav":
        return "wav"
    return "png"


@router.post("/api/moments", response_model=MomentRecord)
def create_moment(req: MomentCreate) -> MomentRecord:
    moment_id = str(uuid4())
    image_url = req.image_url

    if req.image_base64 and not image_url:
        try:
            img_bytes = decode_base64_payload(req.image_base64, "image")
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        ext = _ext_for_mime(req.image_mime_type)
        image_url = get_media_store().save_bytes(
            f"moments/{moment_id}/snap.{ext}", img_bytes, req.image_mime_type
        )

    record = MomentRecord(
        id=moment_id,
        created_at=datetime.now(timezone.utc).isoformat(),
        session=req.session,
        envelope=req.envelope,
        explanation=req.explanation,
        image_url=image_url,
        teacher_note=req.teacher_note,
        meeting_code=req.meeting_code,
    )
    return get_moment_store().save(record)


@router.get("/api/moments", response_model=list[MomentRecord])
def list_moments(session: str = Query(..., min_length=1)) -> list[MomentRecord]:
    return get_moment_store().list_by_session(session)


@router.post("/api/moments/{moment_id}/revision", response_model=MomentRecord)
def generate_moment_revision(
    moment_id: str, req: RevisionGenerateRequest
) -> MomentRecord:
    store = get_moment_store()
    moment = store.get(moment_id)
    if moment is None:
        raise HTTPException(status_code=404, detail=f"Moment '{moment_id}' not found.")

    cfg = get_settings()
    teacher_note = (
        req.teacher_note if req.teacher_note is not None else moment.teacher_note
    )
    meeting_code = req.meeting_code or moment.meeting_code or ""

    aligned_transcript = moment.aligned_transcript
    transcript_warning: str | None = None

    # Resolve teacher transcript via Meet REST API v2 (or provided entries), else fallback note
    entries: list[TranscriptEntry] = []
    if req.transcript_entries:
        entries = [
            TranscriptEntry(
                text=str(e.get("text", "")),
                start_time=str(e.get("startTime") or e.get("start_time") or ""),
                end_time=str(e.get("endTime") or e.get("end_time") or ""),
                participant=str(e.get("participant", "")),
                language_code=str(e.get("languageCode") or e.get("language_code") or ""),
            )
            for e in req.transcript_entries
        ]
    elif meeting_code and req.meet_access_token:
        entries, transcript_warning = fetch_meet_transcript_entries(
            meeting_code, req.meet_access_token
        )
    elif not aligned_transcript:
        transcript_warning = (
            "Meet transcript unavailable — add a teacher note below if desired."
        )

    if entries:
        excerpt, _ = align_transcript_to_timestamp(entries, moment.created_at)
        if excerpt:
            aligned_transcript = excerpt
        else:
            transcript_warning = (
                "No transcript lines matched this moment's timestamp window (+/- 90s)."
            )

    teacher_context = "\n".join(
        part for part in [aligned_transcript, teacher_note] if part.strip()
    )

    try:
        recap, questions = generate_revision_content(
            moment=moment,
            language=req.language,
            teacher_context=teacher_context,
            settings=cfg,
        )
    except GeminiConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except GeminiValidationError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502, detail=f"Revision generation failed: {exc}"
        ) from exc

    audio_bytes, audio_mime, audio_provider = synthesize_recap_audio(
        recap, req.language, cfg
    )
    ext = _ext_for_mime(audio_mime)
    audio_url = get_media_store().save_bytes(
        f"moments/{moment.id}/recap-{req.language}.{ext}", audio_bytes, audio_mime
    )

    updated = moment.model_copy(
        update={
            "teacher_note": teacher_note,
            "meeting_code": meeting_code or moment.meeting_code,
            "aligned_transcript": aligned_transcript,
            "revision": RevisionLabData(
                recap=recap,
                language=req.language,
                questions=questions,
                audio_url=audio_url,
                audio_provider=audio_provider,
                teacher_note=teacher_note,
                aligned_transcript=aligned_transcript,
                transcript_warning=transcript_warning,
                video_url=moment.revision.video_url if moment.revision else None,
            ),
        }
    )
    return store.save(updated)


@router.get("/api/media/{rel_path:path}")
def serve_local_media(rel_path: str) -> Response:
    item = get_media_store().read_local(rel_path)
    if item is None:
        raise HTTPException(status_code=404, detail="Media object not found.")
    data, content_type = item
    return Response(content=data, media_type=content_type)



@router.post("/api/moments/{moment_id}/video", response_model=MomentRecord)
def render_moment_video(moment_id: str) -> MomentRecord:
    """Render a low-quality parameterized Manim video for built-in plugin moments."""
    store = get_moment_store()
    moment = store.get(moment_id)
    if moment is None:
        raise HTTPException(status_code=404, detail=f"Moment '{moment_id}' not found.")

    cfg = get_settings()
    try:
        planned = plan_video_render(moment, cfg)
    except GeminiConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except GeminiValidationError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    if planned is None:
        raise HTTPException(
            status_code=400,
            detail="Video recap is skipped for generic moments (fixed plugin templates only).",
        )

    template, params = planned
    try:
        video_url, status = dispatch_video_render(
            moment, template, params, cfg, get_media_store()
        )
    except Exception as exc:
        raise HTTPException(
            status_code=502, detail=f"Manim video render failed: {exc}"
        ) from exc

    base_rev = moment.revision or RevisionLabData(
        recap=moment.explanation or moment.envelope.summary
    )
    updated_rev = base_rev.model_copy(
        update={
            "video_url": video_url,
            "video_template": template,
            "video_params": params,
            "video_status": status,
        }
    )
    updated = moment.model_copy(update={"revision": updated_rev})
    return store.save(updated)
