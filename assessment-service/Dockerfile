FROM python:3.12-slim AS protos

RUN pip install --no-cache-dir --disable-pip-version-check grpcio-tools==1.86.0
COPY protos/ /protos/
RUN mkdir /gen && python -m grpc_tools.protoc -I /protos \
      --python_out=/gen --grpc_python_out=/gen --pyi_out=/gen \
      /protos/policy/v1/policy.proto

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    MALLOC_ARENA_MAX=2 \
    PYTHONPATH=/app/gen \
    PHOTOS_DIR=/data/photos

WORKDIR /app

COPY assessment-service/requirements.txt .
RUN pip install -r requirements.txt

COPY assessment-service/ .
COPY --from=protos /gen/ gen/

RUN python -m fraud.train \
    && chmod +x scripts/start.sh \
    && groupadd --gid 10001 appuser && useradd --create-home --uid 10001 --gid 10001 appuser \
    && mkdir -p /data/photos && chown 10001:10001 /data/photos
USER 10001:10001

EXPOSE 8082

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8082/health/live').status==200 else 1)"

CMD ["scripts/start.sh"]
