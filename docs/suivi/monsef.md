# Suivi Track M — Platform & Claims (`monsef`)

- **Branche** : `monsef`
- **Périmètre** : `claim-service/`, `api-gateway/`, `k8s/`, `service-mesh/`, `.github/workflows/claim-*.yml`, `.github/workflows/gateway.yml`, `compose.yaml`

---

## How to run locally

### Prérequis
- Docker Desktop (avec Docker Compose v2.20+ pour la directive `include`)
- Python 3.11+ (pour exécuter les tests unitaires en local)

### 1. Démarrer l'infrastructure et les microservices en une commande
Depuis la racine du dépôt :

```powershell
docker compose up --build -d
docker compose ps
```

Services démarrés :

| Service | Rôle | URL / Port local |
| :--- | :--- | :--- |
| `api-gateway` | Point d'entrée REST unique (BFF) | http://localhost:8000/docs |
| `claim-service` | Microservice de gestion des sinistres | http://localhost:8081/docs |
| `postgres` | PostgreSQL 17 (`policies`, `claims`, `assessments`) | `localhost:5432` |
| `redis` | Redis 7 AOF (Streams `claims.events`, cache, rate-limit) | `localhost:6379` |
| `jaeger` | Collecteur OTLP (`4317`) et interface de traces distribuées | http://localhost:16686 |

### 2. Vérifier l'isolation des 3 bases PostgreSQL
Le script [`k8s/local/init-dbs.sql`](../../k8s/local/init-dbs.sql) crée trois rôles isolés (`policy`, `claims`, `assessments`) où chaque microservice possède uniquement sa propre base :

```powershell
docker compose exec postgres psql -U postgres -c "\l"
```

### 3. Arrêter et nettoyer
```powershell
# Arrêter les conteneurs (conserve les volumes pgdata et redisdata)
docker compose down

# Réinitialiser complètement les bases locales (supprime les volumes)
docker compose down -v
```

### 4. Lancer les tests unitaires de `claim-service`
```powershell
cd claim-service
python -m pip install -r requirements-dev.txt
python -m pytest -v
python -m ruff check .
python -m ruff format --check .
```

---

## Journal d'avancement (Track M : Steps 8 → 27 — Terminé ✅)

| Step | Statut | Commit | Résumé |
| :---: | :---: | :---: | :--- |
| **1–7** | ✅ Fait | `01d4695`…`6331814` | `policy-service` initial, Docker Hub, Minikube, `api-gateway`, Service Mesh Istio (`service-mesh/istio-mesh.yaml`) |
| **8** | ✅ Fait | `2c159cf` | `claim-service` : schémas Pydantic (`CamelModel`), erreurs RFC 9457 (`application/problem+json`), logs JSON, `Dockerfile` non-root + `HEALTHCHECK`, `compose.yaml`, 12 tests `pytest` |
| **9** | ✅ Fait | `788ab37` | `claim-service` : machine à états stricte (`domain/state_machine.py`), `timeline[]`, `POST /claims/{id}/transitions`, dépréciation de `PATCH /claims/{id}/status`, tests table-driven complets |
| **10** | ✅ Fait | `87514d7` | Infra locale Docker Compose (`k8s/local/compose.infra.yaml`, `k8s/local/init-dbs.sql`, `api-gateway/compose.yaml`, `compose.yaml` racine) + guide local |
| **11** | ✅ Fait | `e7699ce` | Persistance PostgreSQL pour `claim-service` (SQLModel async, `ClaimRow`, `ClaimEventRow`, `OutboxRow`, migrations Alembic `0001_init.py`, `scripts/seed.py`, contrôleur 100 % `async`) |
| **12** | ✅ Fait | `0ca512f` | Soumission idempotente (`Idempotency-Key`, table `idempotency_keys`, hash SHA-256 canonique, purge 24h en `lifespan`, génération serveur `CLM-YYYY-NNNNNN` via séquence PostgreSQL `claim_id_seq`) |
| **13** | ✅ Fait | `096907a` | Client gRPC `claim-service → policy-service` (`PolicyGrpcClient` partagé en `lifespan`, `CheckCoverage` + `GetPolicy`, deadline `2s`, `gen_proto.sh`, `Dockerfile` multi-stage, tests avec `fake_policy_grpc.py`) |
| **14** | ✅ Fait | `5213500` | Transactional Outbox → Redis Streams (`events/outbox.py` CloudEvents 1.0, `events/relay.py` avec `FOR UPDATE SKIP LOCKED`, `XADD claims.events MAXLEN ~ 10000`, tests panne/reprise Redis) |
| **15** | ✅ Fait | `f241771` | CI GitHub Actions pour Track M (`.github/workflows/claim-service.yml` & `gateway.yml` : ruff, pytest Postgres/Redis, `alembic check`, Schemathesis, buildx multi-arch `amd64/arm64`, scan Trivy `CRITICAL`) |
| **16** | ✅ Fait | `0b8f18d` | Gateway v2 (`api-gateway/`) : client `httpx.AsyncClient` partagé en `lifespan`, auth JWT cookie `httpOnly` (`jean`/`claire`/`admin` bcrypt), rate limit login Redis (5/min/IP), anti-spoofing `X-User-*`, scoping client (`404` anti-fuite) et routes `/api/v1` |
| **17** | ✅ Fait | `83463a5` | Mises à jour temps réel SSE (`GET /api/v1/events/stream`, `XREAD BLOCK 15000` sur `claims.events`, filtrage par rôle/client, `Last-Event-ID`, heartbeat `ping` toutes les 15s) |
| **18** | ✅ Fait | `9aae219` | BFF agrégation KPIs (`GET /claims/stats`, `GET /api/v1/dashboard/kpis` en parallèle + cache Redis 30s + `lossRatio`), schémas typés OpenAPI et `scripts/export_openapi.py` (validé en CI) |
| **19** | ✅ Fait | `499c37c` | Triage IA / STP dans `claim-service` (`domain/triage.py`, `services/assessment_client.py` timeout 2s + 1 retry + dégradation gracieuse, snapshot JSONB `claims.assessment` + `priority`, migration `0003`, tests table-driven) |
| **20** | ✅ Fait | `6103f29` | Infrastructure Kubernetes (`k8s/infra/` : namespace `auto-insurance`, StatefulSet `postgres:17` + PVC 1Gi + ConfigMap `init-dbs.sql`, Deployment `redis:7-alpine` AOF + PVC 256Mi, template `secrets.example.yaml`, `kustomization.yaml`) |
| **21** | ✅ Fait | `16c0bca` | Manifests K8s production-grade (`claim-service/k8s/` + `api-gateway/k8s/` : `replicas: 2`, `initContainer` Alembic, `securityContext` non-root + readOnlyRootFilesystem, probes `/health/live` & `/health/ready`, HPA CPU 70 % 2→5, PDB `minAvailable: 1`) |
| **22** | ✅ Fait | `c2461e4` | **Gateway API Istio** (`k8s/edge/gateway.yaml` : `Gateway` `public` + `HTTPRoute` `/api` → `api-gateway:8000`, `/` → `frontend:8080`, suppression du vieux `NodePort 30000`, ajout `.gitattributes` `eol=lf`) |
| **23** | ✅ Fait | `3af81f9` | **Zero-Trust 3 couches** : Istio mTLS `STRICT` global + `AuthorizationPolicy` (`deny-all` + matrice SPIFFE), `DestinationRule`/`VirtualService` (HTTP + gRPC), K8s RBAC (`auto-insurance-viewer`), `NetworkPolicy` (default-deny L3/L4) et Pod Security Admission `restricted` |
| **24** | ✅ Fait | `0a14cb5` | **Observabilité** : OpenTelemetry zero-code (`opentelemetry-instrument`) dans `claim-service` et `api-gateway`, `trace_id`/`span_id` dans les logs JSON, propagation W3C `traceparent` dans CloudEvents, stack `k8s/observability/` (OTel Collector + Jaeger + dashboard Grafana JSON) |
| **25** | ✅ Fait | `aec96ed` | **Preuve de résilience (Chaos Engineering)** : `service-mesh/chaos/fault-delay.yaml` (3s sur 50 %), `fault-abort.yaml` (30 % 503), script automatisé `scripts/chaos-demo.sh` et rapport `docs/resilience.md` |
| **26** | ✅ Fait | `17c46eb` | **Déploiement Cloud (Phase 6)** : overlays Kustomize (`k8s/overlays/minikube/` et `k8s/overlays/cloud/`), script de nettoyage `scripts/teardown-cloud.sh` et guide `docs/cloud.md` |
| **27** | ✅ Fait | _release `v2.0.0`_ | **Release `v2.0.0` & Documentation finale** : `README.md` racine (architecture Mermaid, quick start Compose/Minikube/Cloud, comptes démo, Swagger/Jaeger), script de soutenance `docs/demo-script.md` (10 min / 8 actes), suivi complet avec hashes Git et procédure de tag `v2.0.0` |
