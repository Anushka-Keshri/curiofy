# Multi-stage Cloud Run container for Curiofy React + Vite frontend.
# Build from repo root: docker build -f frontend/Dockerfile -t curiofy-frontend .
FROM node:22-alpine AS builder

WORKDIR /repo
COPY shared /repo/shared
COPY frontend/package.json frontend/package-lock.json /repo/frontend/
RUN npm --prefix /repo/frontend ci

COPY frontend /repo/frontend
ARG VITE_GCP_PROJECT_NUMBER=""
ARG VITE_API_BASE_URL=""
ENV VITE_GCP_PROJECT_NUMBER=$VITE_GCP_PROJECT_NUMBER \
    VITE_API_BASE_URL=$VITE_API_BASE_URL
RUN npm --prefix /repo/frontend run build

FROM nginx:1.27-alpine
ENV PORT=8080 \
    BACKEND_URL=http://127.0.0.1:8000
COPY --from=builder /repo/frontend/dist /usr/share/nginx/html
COPY frontend/nginx.conf.template /etc/nginx/templates/default.conf.template
EXPOSE 8080

