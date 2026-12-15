#!/bin/sh
set -e

alembic upgrade head

exec uvicorn main:app --host 0.0.0.0 --port "${HTTP_PORT:-8082}" --no-access-log
