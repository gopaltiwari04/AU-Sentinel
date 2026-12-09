FROM python:3.12-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
COPY backend/requirements.txt backend/
COPY --from=ghcr.io/astral-sh/uv:0.9.15 /uv /usr/local/bin/uv
ENV UV_HTTP_TIMEOUT=180 UV_HTTP_RETRIES=5
RUN uv pip install --system --no-cache -r backend/requirements.txt
COPY models models
COPY backend backend
COPY data/checks.json /app/bundled/checks.json
ENV SENTINEL_DATA=/app/data
CMD ["python","-m","backend.serve"]

