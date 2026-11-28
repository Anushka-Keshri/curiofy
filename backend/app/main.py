"""Curiofy FastAPI application entrypoint."""

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from jsonschema import ValidationError

from app.config import get_settings
from app.gemini_client import GeminiConfigError, GeminiValidationError
from app.gemini_service import (
    ask_with_gemini,
    explain_with_gemini,
    snap_with_gemini,
    transcribe_with_gemini,
)
from app.generic_sim import generate_generic_sim_with_gemini
from app.mock_fixtures import (
    list_fixture_names,
    load_fixture_envelope,
    mock_ask_response,
    mock_explain_text,
)
from app.mock_generic import build_mock_generic_html
from app.models import (
    AskRequest,
    AskResponse,
    Envelope,
    ExplainRequest,
    ExplainResponse,
    GenericSimRequest,
    GenericSimResponse,
    SnapRequest,
    TranscribeRequest,
    TranscribeResponse,
)
from app.revision_routes import router as revision_router
from app.schemas import load_plugin_schemas, validate_patch_ops, validate_spec
from app.session_routes import router as session_router
from app.storage import storage_backend_info

settings = get_settings()

app = FastAPI(title="Curiofy API", version="0.4.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(revision_router)
app.include_router(session_router)


@app.get("/health")
def health() -> dict[str, object]:
    cfg = get_settings()
    return {
        "status": "ok",
        "mock_gemini": cfg.mock_gemini,
        "models": {
            "runtime": cfg.gemini_model_runtime,
            "codegen": cfg.gemini_model_codegen,
        },
        "registered_schemas": sorted(load_plugin_schemas().keys()),
        "storage": storage_backend_info(cfg),
    }


@app.get("/api/fixtures")
def get_fixtures() -> dict[str, list[str]]:
    return {"fixtures": list_fixture_names()}


@app.post("/api/snap", response_model=Envelope)
def snap(req: SnapRequest) -> Envelope:
    cfg = get_settings()
    if cfg.mock_gemini:
        try:
            envelope = load_fixture_envelope(req.fixture)
            validate_spec(envelope.domain, envelope.spec)
            return envelope
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValidationError as exc:
            raise HTTPException(status_code=422, detail=f"Schema error: {exc.message}") from exc

    try:
        envelope = snap_with_gemini(req, cfg)
        validate_spec(envelope.domain, envelope.spec)
        return envelope
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GeminiConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except GeminiValidationError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502, detail=f"Gemini snap call failed: {exc}"
        ) from exc


@app.post("/api/ask", response_model=AskResponse)
def ask(req: AskRequest) -> AskResponse:
    cfg = get_settings()
    if cfg.mock_gemini:
        res = mock_ask_response(req.envelope, req.question_text)
        if res.action == "patch":
            try:
                validate_patch_ops(req.envelope.domain, res.ops)
            except ValidationError as exc:
                raise HTTPException(
                    status_code=422, detail=f"Invalid patch op: {exc.message}"
                ) from exc
        return res

    try:
        res = ask_with_gemini(req, cfg)
        if res.action == "patch":
            validate_patch_ops(req.envelope.domain, res.ops)
        return res
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GeminiConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except GeminiValidationError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except ValidationError as exc:
        raise HTTPException(
            status_code=502, detail=f"Invalid patch op from Gemini: {exc.message}"
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502, detail=f"Gemini ask call failed: {exc}"
        ) from exc


@app.post("/api/explain", response_model=ExplainResponse)
def explain(req: ExplainRequest) -> ExplainResponse:
    cfg = get_settings()
    if cfg.mock_gemini:
        return ExplainResponse(explanation=mock_explain_text(req), language=req.language)

    try:
        return explain_with_gemini(req, cfg)
    except GeminiConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except GeminiValidationError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502, detail=f"Gemini explain call failed: {exc}"
        ) from exc


@app.post("/api/transcribe", response_model=TranscribeResponse)
def transcribe(req: TranscribeRequest) -> TranscribeResponse:
    cfg = get_settings()
    if cfg.mock_gemini:
        return TranscribeResponse(transcript="What if I add a second bulb in parallel?")

    try:
        return transcribe_with_gemini(req, cfg)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GeminiConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except GeminiValidationError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502, detail=f"Gemini transcribe call failed: {exc}"
        ) from exc


@app.post("/api/generic-sim", response_model=GenericSimResponse)
def generic_sim(req: GenericSimRequest) -> GenericSimResponse:
    cfg = get_settings()
    if cfg.mock_gemini:
        return GenericSimResponse(html=build_mock_generic_html(req))

    try:
        return generate_generic_sim_with_gemini(req, cfg)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except GeminiConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except GeminiValidationError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502, detail=f"Gemini generic-sim call failed: {exc}"
        ) from exc
