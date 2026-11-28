# Deploying Curiofy to Google Cloud Run

Curiofy deploys to **Google Cloud Run** as two fast web services (plus an optional Manim video Cloud Run Job):

1. **`curiofy-backend`** ([backend/Dockerfile](../backend/Dockerfile)): FastAPI API + Gemini + optional Firestore/GCS/Cloud TTS.
2. **`curiofy-frontend`** ([frontend/Dockerfile](../frontend/Dockerfile)): React/Vite app served via Nginx, automatically reverse-proxying `/api/` and `/health` to `curiofy-backend`.
3. **`curiofy-video-worker`** *(optional)* ([video-worker/Dockerfile](../video-worker/Dockerfile)): Manim Cloud Run Job (enable with `DEPLOY_VIDEO_WORKER=true`).

## Quick Deploy (Backend + Frontend)

1. Enable required APIs once on your GCP project:
   ```bash
   gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com --project=YOUR_PROJECT_ID --quiet
   ```
2. Run the deploy script:
   ```bash
   export GCP_PROJECT_ID="YOUR_PROJECT_ID"
   export GCP_REGION="us-central1"
   export GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
   ./deploy/cloudrun-deploy.sh
   ```

The script prints your public **`https://curiofy-frontend-...run.app`** URL ready to share for your hackathon demo.
