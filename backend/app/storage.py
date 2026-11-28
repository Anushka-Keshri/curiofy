"""
Persistence layer for Curiofy moments (Firestore) and media (Cloud Storage).

Uses Firestore and GCS when GCP_PROJECT_ID / GCS_BUCKET are configured and
MOCK_GEMINI is false; falls back transparently to local JSON/file storage so
the full Revision Lab works locally without cloud credentials.
"""

from functools import lru_cache
import json
from pathlib import Path
from typing import Any, Protocol

from app.config import REPO_ROOT, Settings, get_settings
from app.models import MomentRecord

LOCAL_DATA_DIR = REPO_ROOT / "backend" / ".local_data"


class MomentStore(Protocol):
    def save(self, record: MomentRecord) -> MomentRecord: ...
    def get(self, moment_id: str) -> MomentRecord | None: ...
    def list_by_session(self, session: str) -> list[MomentRecord]: ...


class MediaStore(Protocol):
    def save_bytes(self, rel_path: str, data: bytes, content_type: str) -> str: ...
    def read_local(self, rel_path: str) -> tuple[bytes, str] | None: ...


class LocalMomentStore:
    """In-memory + local JSON file persistence for offline/mock development."""

    def __init__(self, json_path: Path | None = None) -> None:
        self._path = json_path
        self._items: dict[str, MomentRecord] = {}
        if self._path and self._path.exists():
            try:
                raw = json.loads(self._path.read_text(encoding="utf-8"))
                for item in raw:
                    rec = MomentRecord.model_validate(item)
                    self._items[rec.id] = rec
            except Exception:
                self._items = {}

    def _flush(self) -> None:
        if not self._path:
            return
        self._path.parent.mkdir(parents=True, exist_ok=True)
        payload = [r.model_dump() for r in self._items.values()]
        self._path.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    def save(self, record: MomentRecord) -> MomentRecord:
        self._items[record.id] = record
        self._flush()
        return record

    def get(self, moment_id: str) -> MomentRecord | None:
        return self._items.get(moment_id)

    def list_by_session(self, session: str) -> list[MomentRecord]:
        matched = [r for r in self._items.values() if r.session == session]
        return sorted(matched, key=lambda r: r.created_at)


class FirestoreMomentStore:
    """Google Cloud Firestore persistence for moments and Revision Lab specs."""

    def __init__(self, project_id: str, database: str = "(default)") -> None:
        from google.cloud import firestore

        self._client = firestore.Client(project=project_id, database=database)
        self._col = self._client.collection("moments")

    def save(self, record: MomentRecord) -> MomentRecord:
        self._col.document(record.id).set(record.model_dump())
        return record

    def get(self, moment_id: str) -> MomentRecord | None:
        snap = self._col.document(moment_id).get()
        if not snap.exists:
            return None
        return MomentRecord.model_validate(snap.to_dict())

    def list_by_session(self, session: str) -> list[MomentRecord]:
        docs = self._col.where("session", "==", session).stream()
        items = [MomentRecord.model_validate(d.to_dict()) for d in docs]
        return sorted(items, key=lambda r: r.created_at)


class LocalMediaStore:
    """Stores images/audio under backend/.local_data/media and serves via /api/media/."""

    def __init__(self, root: Path | None = None) -> None:
        self._root = root or (LOCAL_DATA_DIR / "media")
        self._types: dict[str, str] = {}

    def save_bytes(self, rel_path: str, data: bytes, content_type: str) -> str:
        safe_rel = rel_path.lstrip("/")
        dest = (self._root / safe_rel).resolve()
        root_resolved = self._root.resolve()
        if not str(dest).startswith(str(root_resolved)):
            raise ValueError("Invalid media path.")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        self._types[safe_rel] = content_type
        return f"/api/media/{safe_rel}"

    def read_local(self, rel_path: str) -> tuple[bytes, str] | None:
        safe_rel = rel_path.lstrip("/")
        target = (self._root / safe_rel).resolve()
        root_resolved = self._root.resolve()
        if not str(target).startswith(str(root_resolved)) or not target.exists():
            return None
        ctype = self._types.get(safe_rel)
        if not ctype:
            if safe_rel.endswith(".mp3"):
                ctype = "audio/mpeg"
            elif safe_rel.endswith(".wav"):
                ctype = "audio/wav"
            elif safe_rel.endswith(".png"):
                ctype = "image/png"
            elif safe_rel.endswith(".jpg") or safe_rel.endswith(".jpeg"):
                ctype = "image/jpeg"
            elif safe_rel.endswith(".mp4"):
                ctype = "video/mp4"
            else:
                ctype = "application/octet-stream"
        return target.read_bytes(), ctype


class GCSMediaStore:
    """Google Cloud Storage uploader for snapped images, TTS audio, and Manim videos."""

    def __init__(self, project_id: str, bucket_name: str) -> None:
        from google.cloud import storage

        self._client = storage.Client(project=project_id or None)
        self._bucket_name = bucket_name
        self._bucket = self._client.bucket(bucket_name)

    def save_bytes(self, rel_path: str, data: bytes, content_type: str) -> str:
        safe_rel = rel_path.lstrip("/")
        blob = self._bucket.blob(safe_rel)
        blob.upload_from_string(data, content_type=content_type)
        return f"https://storage.googleapis.com/{self._bucket_name}/{safe_rel}"

    def read_local(self, rel_path: str) -> tuple[bytes, str] | None:
        return None


def build_moment_store(settings: Settings) -> MomentStore:
    if not settings.mock_gemini and settings.gcp_project_id:
        try:
            return FirestoreMomentStore(
                settings.gcp_project_id, settings.firestore_database
            )
        except Exception:
            pass
    return LocalMomentStore(LOCAL_DATA_DIR / "moments.json")


def build_media_store(settings: Settings) -> MediaStore:
    if not settings.mock_gemini and settings.gcs_bucket:
        try:
            return GCSMediaStore(settings.gcp_project_id, settings.gcs_bucket)
        except Exception:
            pass
    return LocalMediaStore(LOCAL_DATA_DIR / "media")


@lru_cache
def get_moment_store() -> MomentStore:
    return build_moment_store(get_settings())


@lru_cache
def get_media_store() -> MediaStore:
    return build_media_store(get_settings())


def storage_backend_info(settings: Settings) -> dict[str, Any]:
    return {
        "moments": "firestore"
        if isinstance(get_moment_store(), FirestoreMomentStore)
        else "local",
        "media": "gcs" if isinstance(get_media_store(), GCSMediaStore) else "local",
        "gcs_bucket": settings.gcs_bucket or None,
    }

