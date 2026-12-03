# Image Docker optionnelle — Backend FastAPI + SQLModel + Redis
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    BACKEND_PORT=8015

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r backend/requirements.txt

COPY backend ./backend
RUN mkdir -p /app/data && useradd -m -u 1001 appuser && chown -R appuser:appuser /app
USER appuser

EXPOSE 8015

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8015/api/sante || exit 1

CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8015"]
