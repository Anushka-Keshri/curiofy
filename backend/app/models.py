"""Pydantic request/response models mirroring shared/types/envelope.ts."""

from typing import Any, Literal
from pydantic import BaseModel, Field

DomainId = Literal[
    "circuit", "pendulum", "equation", "projectile", "ecosystem", "waves", "generic"
]
IssueSeverity = Literal["error", "warning", "info"]


class Envelope(BaseModel):
    domain: DomainId
    title: str
    summary: str
    spec: dict[str, Any]
    uncertain: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)


class SimulationIssue(BaseModel):
    code: str
    severity: IssueSeverity
    targetId: str | None = None
    params: dict[str, Any] = Field(default_factory=dict)


class SnapRequest(BaseModel):
    image_base64: str | None = None
    mime_type: str = "image/png"
    question: str | None = None
    language: str = "en"
    # Optional hint used in MOCK_GEMINI=true mode to pick a specific fixture
    fixture: str | None = None


class AskRequest(BaseModel):
    envelope: Envelope
    question_text: str | None = None
    audio_base64: str | None = None
    audio_mime_type: str = "audio/webm"
    language: str = "en"


class AskResponse(BaseModel):
    action: Literal["patch", "switch_domain"]
    ops: list[dict[str, Any]] = Field(default_factory=list)
    target_domain: DomainId | None = None
    note: str = ""


class TranscribeRequest(BaseModel):
    audio_base64: str
    audio_mime_type: str = "audio/webm"
    language: str = "en"


class TranscribeResponse(BaseModel):
    transcript: str


class ExplainRequest(BaseModel):
    envelope: Envelope
    simulation_result: dict[str, Any]
    issues: list[SimulationIssue] = Field(default_factory=list)
    language: str = "en"


class ExplainResponse(BaseModel):
    explanation: str
    language: str


class GenericSimRequest(BaseModel):
    envelope: Envelope | None = None
    question: str | None = None
    image_base64: str | None = None
    image_mime_type: str = "image/png"
    audio_base64: str | None = None
    audio_mime_type: str = "audio/webm"
    previous_code: str | None = None
    error_message: str | None = None
    language: str = "en"


class GenericSimResponse(BaseModel):
    html: str


class PracticeQuestion(BaseModel):
    question: str
    options: list[str]
    answer: str
    explanation: str


class RevisionLabData(BaseModel):
    recap: str
    language: str = "en"
    questions: list[PracticeQuestion] = Field(default_factory=list)
    audio_url: str | None = None
    audio_provider: str = ""
    teacher_note: str = ""
    aligned_transcript: str = ""
    transcript_warning: str | None = None
    video_url: str | None = None
    video_template: str | None = None
    video_params: dict[str, Any] = Field(default_factory=dict)
    video_status: str = "none"


class MomentCreate(BaseModel):
    session: str
    envelope: Envelope
    explanation: str = ""
    image_url: str | None = None
    image_base64: str | None = None
    image_mime_type: str = "image/png"
    teacher_note: str = ""
    meeting_code: str | None = None


class MomentRecord(BaseModel):
    id: str
    created_at: str
    session: str
    envelope: Envelope
    explanation: str = ""
    image_url: str | None = None
    teacher_note: str = ""
    meeting_code: str | None = None
    aligned_transcript: str = ""
    revision: RevisionLabData | None = None


class RevisionGenerateRequest(BaseModel):
    language: str = "en"
    teacher_note: str | None = None
    meeting_code: str | None = None
    meet_access_token: str | None = None
    # Optional raw transcript entries (matching Meet API schema) for offline alignment tests
    transcript_entries: list[dict[str, Any]] | None = None

