# Deploying Curiofy to Google Cloud Run

Curiofy runs as three Cloud Run resources:
1. **`curiofy-backend`** (`backend/Dockerfile`): FastAPI API + Gemini + Firestore + GCS + Cloud TTS.
2. **`curiofy-frontend`** (`frontend/Dockerfile`): React/Vite SPA served via Nginx with `/side-panel` SPA fallback and `/api` reverse proxy to `curiofy-backend`.
3. **`curiofy-video-worker`** (`video-worker/Dockerfile`): Cloud Run Job running fixed Manim templates at `-ql` with ffmpeg and fonts.

## Deploy All Three
```bash
chmod +x deploy/cloudrun-deploy.sh
export GCP_PROJECT_ID="your-gcp-project-id"
export GCP_REGION="us-central1"
export GCS_BUCKET="your-gcs-bucket"
export GEMINI_API_KEY="your-gemini-api-key"
export VITE_GCP_PROJECT_NUMBER="your-numeric-project-number"
./deploy/cloudrun-deploy.sh
```

After deployment, replace `https://YOUR_APP_ORIGIN` in `meet/manifest.template.json` with the printed `FRONTEND_URL`.

