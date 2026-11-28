# Curiofy Manim Video Worker (Cloud Run Job)

Renders fixed, parameterized Manim recap videos at low quality (`-ql`) with a strict timeout and uploads MP4s to Cloud Storage. Model-written Manim code is **never** executed.

## Build & Deploy as a Cloud Run Job

```bash
export PROJECT_ID="your-gcp-project"
export REGION="us-central1"
export IMAGE="gcr.io/${PROJECT_ID}/curiofy-video-worker"

# 1. Build image with Manim, ffmpeg, and fonts
docker build -t "${IMAGE}" ./video-worker
docker push "${IMAGE}"

# 2. Deploy Cloud Run Job
gcloud run jobs deploy curiofy-video-worker \
  --image "${IMAGE}" \
  --region "${REGION}" \
  --memory 2Gi \
  --cpu 2 \
  --task-timeout 180s \
  --set-env-vars "GCP_PROJECT_ID=${PROJECT_ID},FIRESTORE_DATABASE=(default)"
```

Then set `MANIM_CLOUD_RUN_JOB=curiofy-video-worker` and `GCP_REGION=us-central1` in `.env`.

