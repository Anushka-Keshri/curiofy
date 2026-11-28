# Separate Cloud Run Job image for rendering low-quality (-ql) Manim recap MP4s.
# Uses Pango/Cairo text rendering with DejaVu & Noto fonts (no 4GB TeXLive needed).
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    libcairo2-dev \
    libpango1.0-dev \
    pkg-config \
    build-essential \
    fonts-dejavu-core \
    fonts-noto-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt

COPY templates /app/templates
COPY render_job.py /app/render_job.py

ENTRYPOINT ["python", "/app/render_job.py"]

