#!/usr/bin/env bash
# Deploy Curiofy (FastAPI backend + React frontend, and optionally Manim video worker) to Cloud Run.
# Usage:
#   export GCP_PROJECT_ID="your-project"
#   export GCP_REGION="us-central1"
#   export GEMINI_API_KEY="your-gemini-key"
#   # Optional:
#   # export GCS_BUCKET="your-curiofy-bucket"
#   # export DEPLOY_VIDEO_WORKER="true"
#   ./deploy/cloudrun-deploy.sh

set -euo pipefail

: "${GCP_PROJECT_ID:?Set GCP_PROJECT_ID}"
: "${GEMINI_API_KEY:?Set GEMINI_API_KEY}"

REGION="${GCP_REGION:-us-central1}"
RUNTIME_MODEL="${GEMINI_MODEL_RUNTIME:-gemini-4-hydrogen}"
CODEGEN_MODEL="${GEMINI_MODEL_CODEGEN:-gemini-4-neon}"
PROJECT_NUM="${VITE_GCP_PROJECT_NUMBER:-}"
GCS_BUCKET_VAL="${GCS_BUCKET:-}"
DEPLOY_VIDEO="${DEPLOY_VIDEO_WORKER:-false}"

REPO_PREFIX="${REGION}-docker.pkg.dev/${GCP_PROJECT_ID}/curiofy"

echo "1/4 Ensuring Artifact Registry repo exists..."
gcloud artifacts repositories describe curiofy --location="${REGION}" --project="${GCP_PROJECT_ID}" --quiet >/dev/null 2>&1 || \
  gcloud artifacts repositories create curiofy --repository-format=docker --location="${REGION}" --project="${GCP_PROJECT_ID}" --quiet

MANIM_JOB_ENV=""
if [ "${DEPLOY_VIDEO}" = "true" ]; then
  echo "2/4 Building and deploying Manim Cloud Run Job (curiofy-video-worker)..."
  gcloud builds submit ./video-worker \
    --project="${GCP_PROJECT_ID}" \
    --tag="${REPO_PREFIX}/video-worker:latest" \
    --quiet

  gcloud run jobs deploy curiofy-video-worker \
    --project="${GCP_PROJECT_ID}" \
    --region="${REGION}" \
    --image="${REPO_PREFIX}/video-worker:latest" \
    --memory=2Gi \
    --cpu=2 \
    --task-timeout=180s \
    --set-env-vars="GCP_PROJECT_ID=${GCP_PROJECT_ID},FIRESTORE_DATABASE=(default)" \
    --quiet
  MANIM_JOB_ENV=",MANIM_CLOUD_RUN_JOB=curiofy-video-worker"
else
  echo "2/4 Skipping optional Manim video worker (set DEPLOY_VIDEO_WORKER=true to deploy it)."
fi

echo "3/4 Building and deploying FastAPI backend (curiofy-backend)..."
gcloud builds submit . \
  --project="${GCP_PROJECT_ID}" \
  --config=deploy/cloudbuild-backend.yaml \
  --substitutions="_IMAGE=${REPO_PREFIX}/backend:latest" \
  --quiet

BACKEND_ENV="MOCK_GEMINI=false,GEMINI_API_KEY=${GEMINI_API_KEY},GEMINI_MODEL_RUNTIME=${RUNTIME_MODEL},GEMINI_MODEL_CODEGEN=${CODEGEN_MODEL},GCP_PROJECT_ID=${GCP_PROJECT_ID},GCP_REGION=${REGION},FIRESTORE_DATABASE=(default)${MANIM_JOB_ENV}"
if [ -n "${GCS_BUCKET_VAL}" ]; then
  BACKEND_ENV="${BACKEND_ENV},GCS_BUCKET=${GCS_BUCKET_VAL}"
fi

gcloud run deploy curiofy-backend \
  --project="${GCP_PROJECT_ID}" \
  --region="${REGION}" \
  --image="${REPO_PREFIX}/backend:latest" \
  --allow-unauthenticated \
  --timeout=180s \
  --memory=1Gi \
  --set-env-vars="${BACKEND_ENV}" \
  --quiet

BACKEND_URL="$(gcloud run services describe curiofy-backend --project="${GCP_PROJECT_ID}" --region="${REGION}" --format='value(status.url)' --quiet)"

echo "4/4 Building and deploying React frontend (curiofy-frontend)..."
gcloud builds submit . \
  --project="${GCP_PROJECT_ID}" \
  --config=deploy/cloudbuild-frontend.yaml \
  --substitutions="_IMAGE=${REPO_PREFIX}/frontend:latest,_PROJECT_NUM=${PROJECT_NUM}" \
  --quiet

gcloud run deploy curiofy-frontend \
  --project="${GCP_PROJECT_ID}" \
  --region="${REGION}" \
  --image="${REPO_PREFIX}/frontend:latest" \
  --allow-unauthenticated \
  --timeout=180s \
  --set-env-vars="BACKEND_URL=${BACKEND_URL}" \
  --quiet

FRONTEND_URL="$(gcloud run services describe curiofy-frontend --project="${GCP_PROJECT_ID}" --region="${REGION}" --format='value(status.url)' --quiet)"
echo ""
echo "Deployed successfully!"
echo "  Public App URL: ${FRONTEND_URL}"
echo "  Side Panel URL: ${FRONTEND_URL}/side-panel"
echo "  Backend API:    ${BACKEND_URL}"
