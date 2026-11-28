"""
Google Meet REST API v2 transcript fetcher & timestamp alignment for Revision Lab.

Official Meet REST API v2 flow:
  1. GET https://meet.googleapis.com/v2/conferenceRecords?filter=space.meeting_code="abc-defg-hij"
  2. GET https://meet.googleapis.com/v2/{conferenceRecord}/transcripts
  3. GET https://meet.googleapis.com/v2/{transcript}/entries
"""

from datetime import datetime, timezone
from typing import Any
import httpx
from pydantic import BaseModel

MEET_API_BASE = "https://meet.googleapis.com/v2"


class TranscriptEntry(BaseModel):
    text: str
    start_time: str
    end_time: str = ""
    participant: str = ""
    language_code: str = ""


def _parse_iso(ts: str) -> datetime:
    normalized = ts.strip().replace("Z", "+00:00")
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def align_transcript_to_timestamp(
    entries: list[TranscriptEntry],
    moment_timestamp_iso: str,
    window_seconds: int = 90,
) -> tuple[str, list[TranscriptEntry]]:
    """
    Match teacher transcript entries occurring within +/- window_seconds of a
    moment's created_at timestamp so the Revision Lab stays aligned with class.
    """
    target = _parse_iso(moment_timestamp_iso)
    matched: list[tuple[datetime, TranscriptEntry]] = []

    for entry in entries:
        if not entry.start_time or not entry.text.strip():
            continue
        try:
            start_dt = _parse_iso(entry.start_time)
            end_dt = _parse_iso(entry.end_time) if entry.end_time else start_dt
        except ValueError:
            continue

        # Entry overlaps [target - window, target + window]
        delta_start = (start_dt - target).total_seconds()
        delta_end = (end_dt - target).total_seconds()
        if delta_start <= window_seconds and delta_end >= -window_seconds:
            matched.append((start_dt, entry))

    matched.sort(key=lambda pair: pair[0])
    ordered = [e for _, e in matched]
    excerpt = " ".join(e.text.strip() for e in ordered)
    return excerpt, ordered


def fetch_meet_transcript_entries(
    meeting_code: str,
    access_token: str,
    http_client: httpx.Client | None = None,
) -> tuple[list[TranscriptEntry], str | None]:
    """
    Fetch transcript entries from Google Meet REST API v2 for a meeting_code.
    Returns (entries, warning_or_none). Never raises on unavailable transcripts so
    the Revision Lab cleanly falls back to a typed teacher note.
    """
    code = meeting_code.strip()
    if not code:
        return [], "No Meet meeting code provided — add a typed teacher note instead."
    if not access_token.strip():
        return [], "No Meet OAuth access token provided — add a typed teacher note instead."

    headers = {"Authorization": f"Bearer {access_token.strip()}"}
    close_client = http_client is None
    client = http_client or httpx.Client(timeout=10.0)

    try:
        # Step 1: Resolve latest conferenceRecord for this meeting code
        rec_res = client.get(
            f"{MEET_API_BASE}/conferenceRecords",
            params={"filter": f'space.meeting_code="{code}"'},
            headers=headers,
        )
        if rec_res.status_code >= 400:
            return (
                [],
                f"Meet API unavailable (HTTP {rec_res.status_code}) — use a typed teacher note.",
            )
        records = rec_res.json().get("conferenceRecords", [])
        if not records:
            return [], f"No conference record found for '{code}' — use a typed teacher note."
        conference_name = records[0]["name"]

        # Step 2: List transcripts for the conferenceRecord
        tr_res = client.get(f"{MEET_API_BASE}/{conference_name}/transcripts", headers=headers)
        if tr_res.status_code >= 400:
            return (
                [],
                f"Meet transcripts unavailable (HTTP {tr_res.status_code}) — use a typed teacher note.",
            )
        transcripts = tr_res.json().get("transcripts", [])
        if not transcripts:
            return [], "No Meet transcript enabled for this class — add a typed teacher note."
        transcript_name = transcripts[0]["name"]

        # Step 3: List transcript entries
        entries_res = client.get(
            f"{MEET_API_BASE}/{transcript_name}/entries", headers=headers
        )
        if entries_res.status_code >= 400:
            return (
                [],
                f"Meet transcript entries unavailable (HTTP {entries_res.status_code}).",
            )
        raw_entries: list[dict[str, Any]] = entries_res.json().get("transcriptEntries", [])
        parsed = [
            TranscriptEntry(
                text=item.get("text", ""),
                start_time=item.get("startTime", ""),
                end_time=item.get("endTime", ""),
                participant=item.get("participant", ""),
                language_code=item.get("languageCode", ""),
            )
            for item in raw_entries
            if item.get("text")
        ]
        return parsed, None
    except httpx.HTTPError as exc:
        return [], f"Meet transcript fetch failed ({exc}) — use a typed teacher note."
    finally:
        if close_client:
            client.close()

