#!/bin/sh
set -e

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROTOS="${PROTOS_DIR:-$ROOT/../protos}"
OUT="${GEN_DIR:-$ROOT/gen}"

mkdir -p "$OUT"
python -m grpc_tools.protoc -I "$PROTOS" \
  --python_out="$OUT" --grpc_python_out="$OUT" --pyi_out="$OUT" \
  "$PROTOS/policy/v1/policy.proto"
