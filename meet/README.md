# Google Meet Add-on Deployment Guide (Milestone 4)

## Manifest Notes (Official Google Meet Add-ons Spec)
- `addOns.meet.web.sidePanelUrl`: Must be HTTPS and its origin must appear in `addOnOrigins`.
- When the side panel loads, the app calls `meet.addon.createAddonSession({ cloudProjectNumber })` and `session.createSidePanelClient()` from `@googleworkspace/meet-addons`.

## Setup Steps
1. Find your **Google Cloud Project Number** (numeric, not project ID) in Google Cloud Console → Project Settings.
2. Put it in `.env` as `VITE_GCP_PROJECT_NUMBER=<your-project-number>` and rebuild the frontend (`cd frontend && npm run build`).
3. Host the frontend over HTTPS (e.g., Cloud Run or an HTTPS tunnel during development).
4. Copy `manifest.template.json` and replace every `https://YOUR_APP_ORIGIN` with your HTTPS origin.
5. Upload the deployment manifest in Google Cloud Console → **Google Workspace Marketplace SDK** → **App Configuration** (or `gcloud workspace-add-ons deployments`).
6. Open a Google Meet call → **Activities** → **Curiofy** to load the side panel, then click **Verify Camera/Mic** in the top status strip to confirm live iframe permissions.

## Camera & Microphone in Meet Iframe
Google Meet owns the call's camera and microphone and embeds add-ons in a cross-origin iframe that does not delegate `camera` / `microphone` via `Permissions-Policy`. Curiofy therefore probes iframe permissions at runtime and makes **photo upload (plus clipboard paste)** the primary capture and **typed text** the always-available question fallback.

