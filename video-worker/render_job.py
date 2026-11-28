"""
Cloud Run Job entrypoint for rendering low-quality (-ql) parameterized Manim MP4s.

Reads configuration from CLI args or Cloud Run env overrides:
  CURIOFY_MOMENT_ID, CURIOFY_TEMPLATE, CURIOFY_PARAMS_JSON, CURIOFY_OUTPUT_URI
Never executes model-written Python code — only fixed Scene classes in templates/scenes.py.
"""

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from typing import Any

from templates.params import TEMPLATE_REGISTRY, validate_template_params

WORKER_ROOT = Path(__file__).resolve().parent
SCENES_FILE = WORKER_ROOT / "templates" / "scenes.py"
DEFAULT_TIMEOUT_S = 90


def build_manim_command(template: str, media_dir: Path) -> list[str]:
    """Construct a safe, low-quality (-ql) Manim CLI argv list without shell=True."""
    if template not in TEMPLATE_REGISTRY:
        raise ValueError(f"Unsupported template '{template}'.")
    _, scene_class = TEMPLATE_REGISTRY[template]
    return [
        "manim",
        "-ql",
        "--disable_caching",
        "--media_dir",
        str(media_dir),
        "-o",
        "recap.mp4",
        str(SCENES_FILE),
        scene_class,
    ]


def render_template_to_mp4(
    template: str,
    params: dict[str, Any],
    output_path: Path,
    timeout_s: int = DEFAULT_TIMEOUT_S,
) -> Path:
    """Validate params, run Manim at -ql with a hard timeout, and copy MP4 to output_path."""
    validated = validate_template_params(template, params)

    with tempfile.TemporaryDirectory(prefix="curiofy-manim-") as tmp:
        media_dir = Path(tmp) / "media"
        cmd = build_manim_command(template, media_dir)

        env = os.environ.copy()
        env["CURIOFY_SCENE_PARAMS"] = validated.model_dump_json()
        env["PYTHONPATH"] = str(WORKER_ROOT)

        subprocess.run(
            cmd,
            env=env,
            check=True,
            timeout=timeout_s,
            capture_output=True,
            text=True,
        )

        rendered = next(media_dir.rglob("recap.mp4"), None)
        if rendered is None:
            raise RuntimeError("Manim exited 0 but recap.mp4 was not found.")

        output_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(rendered, output_path)
        return output_path


def upload_to_gcs(local_mp4: Path, gcs_uri: str) -> str:
    """Upload rendered MP4 to gs://<bucket>/<blob> and return public HTTPS URL."""
    from google.cloud import storage

    if not gcs_uri.startswith("gs://"):
        raise ValueError("GCS URI must start with gs://")
    bucket_name, blob_path = gcs_uri[5:].split("/", 1)
    client = storage.Client()
    blob = client.bucket(bucket_name).blob(blob_path)
    blob.upload_from_filename(str(local_mp4), content_type="video/mp4")
    return f"https://storage.googleapis.com/{bucket_name}/{blob_path}"


def update_firestore_video_url(moment_id: str, video_url: str) -> None:
    """Record the finished video URL on the moment document in Firestore."""
    project = os.environ.get("GCP_PROJECT_ID", "")
    database = os.environ.get("FIRESTORE_DATABASE", "(default)")
    if not project or not moment_id:
        return
    from google.cloud import firestore

    db = firestore.Client(project=project, database=database)
    db.collection("moments").document(moment_id).set(
        {"revision": {"video_url": video_url, "video_status": "ready"}},
        merge=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Curiofy Manim Cloud Run render job")
    parser.add_argument("--moment-id", default=os.environ.get("CURIOFY_MOMENT_ID", ""))
    parser.add_argument("--template", default=os.environ.get("CURIOFY_TEMPLATE", ""))
    parser.add_argument("--params-json", default=os.environ.get("CURIOFY_PARAMS_JSON", "{}"))
    parser.add_argument("--output-uri", default=os.environ.get("CURIOFY_OUTPUT_URI", ""))
    parser.add_argument(
        "--timeout",
        type=int,
        default=int(os.environ.get("CURIOFY_RENDER_TIMEOUT_S", str(DEFAULT_TIMEOUT_S))),
    )
    args = parser.parse_args()

    params = json.loads(args.params_json)
    with tempfile.TemporaryDirectory(prefix="curiofy-out-") as out_dir:
        local_mp4 = Path(out_dir) / "recap.mp4"
        render_template_to_mp4(args.template, params, local_mp4, timeout_s=args.timeout)

        if args.output_uri.startswith("gs://"):
            public_url = upload_to_gcs(local_mp4, args.output_uri)
            update_firestore_video_url(args.moment_id, public_url)
            print(json.dumps({"status": "ready", "video_url": public_url}))
        elif args.output_uri:
            dest = Path(args.output_uri)
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(local_mp4, dest)
            print(json.dumps({"status": "ready", "video_path": str(dest)}))
        else:
            print(json.dumps({"status": "ready", "bytes": local_mp4.stat().st_size}))


if __name__ == "__main__":
    main()

