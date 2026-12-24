# Observabilité (Step 24) — OpenTelemetry, Jaeger, Prometheus, Grafana & Kiali

Ce dossier déploie la couche d'observabilité dans le namespace `observability` :
- **OpenTelemetry Collector** (`otel-collector.observability:4317`) : reçoit les traces OTLP gRPC/HTTP des microservices et les transmet par lots à Jaeger.
- **Jaeger All-in-One** (`jaeger.observability:16686`) : interface de visualisation des traces distribuées bout-en-bout (`browser → api-gateway → claim-service → gRPC policy-service → Postgres → Redis`).
- **Dashboard Grafana** ([`dashboards/auto-insurance-dashboard.json`](dashboards/auto-insurance-dashboard.json)) : débit par service, latence p95, taux d'erreur 5xx et sinistres créés par minute.

---

## 1. Déployer les addons Istio (Prometheus, Grafana, Kiali)

Ces addons officiels sont fournis par la release Istio (à installer une fois sur le cluster) :

```bash
ISTIO_VERSION="release-1.24"
kubectl apply -f "https://raw.githubusercontent.com/istio/istio/${ISTIO_VERSION}/samples/addons/prometheus.yaml"
kubectl apply -f "https://raw.githubusercontent.com/istio/istio/${ISTIO_VERSION}/samples/addons/grafana.yaml"
kubectl apply -f "https://raw.githubusercontent.com/istio/istio/${ISTIO_VERSION}/samples/addons/kiali.yaml"
kubectl rollout status deployment/kiali -n istio-system
```

## 2. Ouvrir les interfaces en local (Minikube / Cloud)

```bash
# Jaeger (traces OpenTelemetry) -> http://localhost:16686
kubectl -n observability port-forward svc/jaeger 16686:16686

# Grafana (dashboards Prometheus) -> importer dashboards/auto-insurance-dashboard.json
istioctl dashboard grafana

# Kiali (topologie temps réel du Service Mesh + mTLS)
istioctl dashboard kiali
```

## 3. Vérifier une trace bout-en-bout (Done-when Step 24)

1. Envoyer un `POST /api/v1/claims` (via le frontend ou Swagger) avec un `Idempotency-Key`.
2. Ouvrir Jaeger (`http://localhost:16686`), sélectionner le service **`api-gateway`** et cliquer sur **Find Traces**.
3. Vérifier qu'une seule trace relie :
   - `api-gateway` (HTTP `POST /api/v1/claims`)
   - `claim-service` (HTTP + gRPC `CheckCoverage` + SQLAlchemy PostgreSQL + Redis `XADD`)
   - Les logs JSON contiennent le même `trace_id` et l'événement CloudEvents dans `claims.events` porte l'attribut W3C `traceparent`.

---

## 4. Issue à ouvrir pour Track O (`policy-service` & `assessment-service`)

Pour compléter la trace bout-en-bout jusque dans `policy-service` et `assessment-service`, ouvrir une issue GitHub assignée à Oussama avec le contenu suivant :

> **Titre :** Enable OpenTelemetry zero-code tracing in `policy-service` and `assessment-service`
>
> **Corps :**
> - Add `opentelemetry-distro>=0.50b0` and `opentelemetry-exporter-otlp>=1.30.0` to `requirements.txt`.
> - Run `opentelemetry-bootstrap -a install` during `Dockerfile` build.
> - In `scripts/start.sh`, wrap `uvicorn` with `opentelemetry-instrument` when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
> - In `k8s/deployment.yaml`, add `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector.observability:4317`, `OTEL_EXPORTER_OTLP_PROTOCOL=grpc`.
> - (Bonus) Read CloudEvents `traceparent` from `claims.events` in `policy-service/events/consumer.py` with `opentelemetry.propagate.extract`.
