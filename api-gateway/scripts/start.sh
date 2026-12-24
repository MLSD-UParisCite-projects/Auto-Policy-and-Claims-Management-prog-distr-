#!/bin/sh
set -e

if [ -n "$OTEL_EXPORTER_OTLP_ENDPOINT" ]; then
  exec opentelemetry-instrument uvicorn main:app --host 0.0.0.0 --port "${HTTP_PORT:-8000}" --no-access-log
fi

exec uvicorn main:app --host 0.0.0.0 --port "${HTTP_PORT:-8000}" --no-access-log
