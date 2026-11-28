# Curiofy

**Curiofy** is an interactive AI science lab and Google Meet add-on for online classes. Snap or paste any diagram, sketch, or formula from a lesson, ask *"what if?"* questions by voice or text in your own language, explore deterministic physics/math simulations (or sandboxed AI-generated labs for any science topic), and review after class in the **Revision Lab**.

## Key Features

- **Snap & Simulate:** Upload or paste (`Ctrl+V`) any whiteboard/textbook diagram. Curiofy classifies the topic and extracts a validated JSON specification—or routes uncovered topics to a sandboxed **Interactive AI Lab**.
- **6 Deterministic Dark-Lab Plugins** (verified client-side solvers + fullscreen mode + direct canvas interaction):
  - **Circuit** — Modified Nodal Analysis (MNA) solver with live current flow, glowing bulbs, clickable switches, and `SHORT_CIRCUIT` / `OVERVOLTAGE` / `OPEN_CIRCUIT` / `FLOATING_NODE` fault detection.
  - **Pendulum** — Nonlinear RK4 solver with draggable bob, protractor arc, velocity vector, and synced Angle & Energy oscilloscope charts.
  - **Equation** — `mathjs` live curve plotter with interactive `(x, y)` hover/drag crosshair probe and editable formula bar.
  - **Projectile** — Ballistic trajectory solver with drag-to-aim launch vector, optional air drag, and live velocity vector.
  - **Ecosystem** — Lotka–Volterra predator–prey simulator with animated Population vs. Time and Phase-Space Orbit plots.
  - **Waves** — Multi-wave superposition oscilloscope with live constructive/destructive interference readout.
- **Sandboxed Interactive AI Lab (Any Topic):** Generates self-contained HTML5 Canvas simulations (e.g., ray optics, food webs, chemistry, mechanics) inside a strict `sandbox="allow-scripts"` iframe with `default-src 'none'` CSP, fullscreen mode, automatic error recovery, and fast-model fallback.
- **Voice & Text "What if?" Ask:** Record your voice to transcribe it into editable text (`/api/transcribe` + live browser speech preview), review it, and apply schema-validated patches or regenerate the lab in any language.
- **Revision Lab:** Save class moments to generate 3 practice questions, spoken recaps (Google Cloud TTS), Google Meet transcript alignment (with teacher-note fallback), and parameterized Manim recap videos.
- **Google Meet Add-on Ready:** Integrates with `@googleworkspace/meet-addons` with automatic side-panel layout and media capability detection.

## Repository Layout

- `shared/` — Single source of truth for TypeScript types, JSON schemas (`shared/schemas/*.json`), and demo fixtures.
- `frontend/` — React + Vite + TypeScript UI, plugin registry, deterministic browser solvers, and sandbox runner.
- `backend/` — Python FastAPI service (`google-genai` SDK, schema validation + retry, Firestore/GCS or local storage, Cloud TTS, Manim trigger).
- `meet/` — Google Meet Add-on manifest template and setup guide ([meet/README.md](meet/README.md)).
- `video-worker/` — Parameterized Manim Cloud Run Job worker ([video-worker/README.md](video-worker/README.md)).
- `deploy/` — Cloud Run deployment script and Cloud Build configs ([deploy/README.md](deploy/README.md)).

## Prerequisites

- **Python 3.11+**
- **Node.js 18+** and `npm`
- *(Optional)* A **Gemini API key** from [Google AI Studio](https://aistudio.google.com/) — not required for Mock Mode.

## Setup & Run Locally

### 1. Configure Environment Variables

Copy `.env.example` to `.env` in the project root:

```bash
cp .env.example .env
```

- **Mock Mode (no API key needed):** Set `MOCK_GEMINI=true` in `.env` to try all 14 built-in fixtures, solvers, mock AI explanations, and Revision Lab immediately.
- **Live Gemini Mode (default):** Edit `.env` and add your key:
  ```env
  GEMINI_API_KEY=your_api_key_here
  GEMINI_MODEL_RUNTIME=gemini-4-hydrogen
  GEMINI_MODEL_CODEGEN=gemini-4-neon
  MOCK_GEMINI=false
  VITE_API_BASE_URL=
  ```
  > **Note:** Leave `VITE_API_BASE_URL=` empty during local development and Cloud Shell Web Preview so Vite proxies `/api` and `/health` directly to the local FastAPI backend.

### 2. Install Backend & Frontend Dependencies

```bash
# Backend (creates an isolated virtual environment)
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# Frontend
cd ../frontend
npm install
```

### 3. Start the Dev Servers

Open **two terminals** from the repository root:

**Terminal 1 — FastAPI Backend (port 8000):**
```bash
cd backend
.venv/bin/uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

**Terminal 2 — Vite Frontend (port 5173):**
```bash
cd frontend
npm run dev -- --host 0.0.0.0 --port 5173
```

Open **`http://localhost:5173`** (or Cloud Shell Web Preview on port `5173`).

## Running Tests & Production Build

```bash
# Backend unit & API tests (pytest runs deterministically in mock mode)
cd backend && .venv/bin/pytest -v

# Frontend solver, layout, Meet, and sandbox tests
cd frontend && npm test

# Frontend TypeScript check & production build
cd frontend && npm run build
```

## Optional Cloud Deployment & Integrations

- **Cloud Run Deployment:** See [deploy/README.md](deploy/README.md) for `deploy/cloudrun-deploy.sh` and Dockerfiles.
- **Google Meet Add-on:** See [meet/README.md](meet/README.md) for manifest configuration and testing in a Meet call.
- **Manim Recap Videos:** See [video-worker/README.md](video-worker/README.md) for rendering parameterized video templates.
