"""Teacher Mode class-sharing state routes (works standalone and alongside Meet CoDoing)."""

from datetime import datetime, timezone
from fastapi import APIRouter
from pydantic import BaseModel

from app.models import Envelope

router = APIRouter()


class SharedSimulationPublish(BaseModel):
    envelope: Envelope
    explanation: str = ""
    teacher_name: str = "Teacher"


class SharedSimulationState(SharedSimulationPublish):
    session: str
    version: int
    updated_at: str


_SHARED_BY_SESSION: dict[str, SharedSimulationState] = {}


@router.post("/api/sessions/{session}/shared", response_model=SharedSimulationState)
def publish_shared_simulation(
    session: str, req: SharedSimulationPublish
) -> SharedSimulationState:
    prev = _SHARED_BY_SESSION.get(session)
    next_version = (prev.version + 1) if prev else 1
    state = SharedSimulationState(
        session=session,
        version=next_version,
        updated_at=datetime.now(timezone.utc).isoformat(),
        **req.model_dump(),
    )
    _SHARED_BY_SESSION[session] = state
    return state


@router.get(
    "/api/sessions/{session}/shared",
    response_model=SharedSimulationState | None,
)
def get_shared_simulation(session: str) -> SharedSimulationState | None:
    return _SHARED_BY_SESSION.get(session)

