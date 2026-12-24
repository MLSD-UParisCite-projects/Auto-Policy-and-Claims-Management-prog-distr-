#!/bin/sh
set -e

alembic upgrade head

if [ "$SEED_DEMO_DATA" = "true" ]; then
  python -m scripts.seed
fi

if [ -n "$OTEL_EXPORTER_OTLP_ENDPOINT" ]; then
  exec opentelemetry-instrument uvicorn main:app --host 0.0.0.0 --port "${HTTP_PORT:-8081}" --no-access-log
fi

exec uvicorn main:app --host 0.0.0.0 --port "${HTTP_PORT:-8081}" --no-access-log
