# Auto Policy & Claims Management (`v2.0.0`)

Plateforme distribuée de **gestion des polices d'assurance automobile et des sinistres** (M1 MLSD — Université Paris Cité, *Programmation Distribuée*), construite selon une architecture microservices cloud-native avec **FastAPI**, **gRPC**, **PostgreSQL**, **Redis Streams**, **React**, **Kubernetes**, **Istio Service Mesh** et **OpenTelemetry**.

---

## 1. Architecture cible

```mermaid
flowchart LR
    U["Browser (React SPA)"] -- "HTTP(S) / Gateway API (Istio)" --> GWAPI["Istio Gateway (Gateway API)"]
    GWAPI -- "/" --> FE["frontend (nginx :8080)"]
    GWAPI -- "/api/*" --> GW["api-gateway / BFF (:8000)<br/>JWT cookie · SSE · KPIs"]

    subgraph NS["namespace auto-insurance (Istio mTLS STRICT · Zero-Trust)"]
      GW -- "REST" --> PS["policy-service (:8080 REST, :50051 gRPC)"]
      GW -- "REST" --> CS["claim-service (:8081)"]
      GW -- "REST (multipart photos)" --> AS["assessment-service (:8082)<br/>Vision IA + IsolationForest"]
      CS -- "gRPC CheckCoverage (2s deadline)" --> PS
      CS -- "REST GET /assessments/{id}" --> AS
      CS -- "Outbox relay -> XADD" --> R[("Redis Streams<br/>claims.events")]
      R -- "XREADGROUP (Bonus-Malus)" --> PS
      R -- "XREAD -> SSE" --> GW
      PS --> PG1[("PostgreSQL db: policies")]
      CS --> PG2[("PostgreSQL db: claims")]
      AS --> PG3[("PostgreSQL db: assessments")]
      AS --> PV[("PVC: photos")]
    end

    NS -. "OTLP traces (W3C traceparent)" .-> OTEL["OTel Collector -> Jaeger"]
    NS -. "Envoy metrics (:15090)" .-> PROM["Prometheus -> Grafana / Kiali"]
```

### Décisions d'architecture clés

- **REST au bord, gRPC en interne** : les clients web et mobiles parlent REST/JSON (`/api/v1/*`) au BFF (`api-gateway`) ; la vérification de garantie critique `claim-service → policy-service` et l'enrichissement fraude `assessment-service → policy-service` utilisent **gRPC/Protobuf** (`protos/policy/v1/policy.proto`) avec deadline stricte de `2s`.
- **Database-per-service** : un seul PostgreSQL 17 léger contenant **3 bases isolées** (`policies`, `claims`, `assessments`) et 3 rôles dédiés ([`k8s/local/init-dbs.sql`](k8s/local/init-dbs.sql)), avec migrations **Alembic**.
- **Fiabilité & cohérence** :
  - `Idempotency-Key` sur `POST /claims` + séquence PostgreSQL `CLM-YYYY-NNNNNN` (zéro doublon sur double clic ou retry réseau).
  - `ETag` / `If-Match` sur `policy-service` (protection contre les écrasements concurrents).
  - **Transactional Outbox + Redis Streams** (`claims.events`, CloudEvents 1.0 + `traceparent`) : la mise à jour de statut et l'événement partent dans la **même transaction SQL**.
  - **Erreurs standardisées RFC 9457** (`application/problem+json`) sur tous les services.
- **IA consultative + Triage STP** : `assessment-service` analyse les photos (Claude / Gemini / mode `mock` déterministe hors-ligne) et calcule un score de fraude (Isolation Forest + règles métier). `claim-service` applique un triage explicite (`STP` automatique pour les petits dossiers sains à faible risque, `HIGH` pour fraude élevée, revue expert `NORMAL` sinon — avec dégradation gracieuse si le service IA est indisponible).
- **Sécurité Zero-Trust 3 couches** : JWT HS256 en cookie `httpOnly` + rate-limit Redis + anti-spoofing dans `api-gateway`, **Istio mTLS `STRICT` + `AuthorizationPolicy` (deny-all + matrice SPIFFE)**, **Kubernetes RBAC + `NetworkPolicy` + Pod Security `restricted`**.

---

## 2. Démarrage rapide (Quick Start)

### Option A — Docker Compose (recommandé en local)

Prérequis : **Docker Desktop** (Compose v2.20+).

```bash
# 1. Démarrer toute la stack (Postgres, Redis, Jaeger, 4 microservices + Frontend)
docker compose up --build -d

# 2. Vérifier l'état des conteneurs
docker compose ps

# 3. Arrêter (ajouter -v pour réinitialiser les bases)
docker compose down
```

### Option B — Kubernetes local (Minikube + Istio)

Prérequis : `minikube`, `kubectl`, `istioctl`.

```bash
# 1. Démarrer Minikube et installer Gateway API + Istio
minikube start --cpus=4 --memory=6144
kubectl apply -f https://github.com/kubernetes-sigs/gateway-api/releases/download/v1.2.1/standard-install.yaml
istioctl install --set profile=demo -y

# 2. Créer le namespace et les Secrets (copier .env.k8s.example -> .env.k8s)
kubectl apply -f k8s/infra/namespace.yaml
kubectl -n auto-insurance create secret generic db-credentials \
  --from-literal=POSTGRES_USER=postgres --from-literal=POSTGRES_PASSWORD=postgres
kubectl -n auto-insurance create secret generic jwt-secret \
  --from-literal=JWT_SECRET=dev-change-me-in-production-32bytes
kubectl -n auto-insurance create secret generic ai-api-keys \
  --from-literal=ANTHROPIC_API_KEY="" --from-literal=GEMINI_API_KEY=""

# 3. Déployer avec l'overlay Minikube (1 réplica, stockage local standard)
kubectl apply -k k8s/overlays/minikube

# 4. Exposer la Gateway publique (dans un terminal dédié)
minikube tunnel
```

### Option C — Déploiement Cloud (GKE Autopilot / AKS / EKS)

Les mêmes manifests se déploient sur un cluster Cloud public avec `kubectl apply -k k8s/overlays/cloud` (2 réplicas, HPA `2 → 5`, PDB, StorageClass Cloud, LoadBalancer externe).  
Voir le guide complet et le script de nettoyage dans [`docs/cloud.md`](docs/cloud.md) et [`scripts/teardown-cloud.sh`](scripts/teardown-cloud.sh).

---

## 3. Comptes de démonstration

| Utilisateur | Mot de passe | Rôle | Client ID | Droits principaux |
| :--- | :--- | :--- | :---: | :--- |
| `jean` | `jean123` | `customer` | `CLI-001` | Consulter ses contrats, simuler un devis, déclarer un sinistre (avec photos), suivre ses dossiers en temps réel (SSE), répondre aux demandes de pièces |
| `claire` | `claire123` | `adjuster` | — | Voir tous les sinistres, consulter les pré-évaluations IA & fraude, approuver / rejeter / demander des compléments, accéder au Dashboard KPIs |
| `admin` | `admin123` | `admin` | — | Tous les droits expert + créer/modifier/suspendre les polices (avec `ETag`/`If-Match`) et marquer un sinistre comme payé (`PAID`) |

---

## 4. Accès aux interfaces, Swagger & Observabilité

| Interface | URL locale (Docker Compose) | Accès Kubernetes |
| :--- | :--- | :--- |
| **Application Web (React)** | http://localhost:5173 (ou http://localhost:8088) | `http://<GATEWAY_IP>/` |
| **API Gateway / BFF (Swagger)** | http://localhost:8000/docs | `http://<GATEWAY_IP>/api/v1/openapi.json` |
| **Policy Service (Swagger)** | http://localhost:8080/docs | Interne (`policy-service:8080` + gRPC `:50051`) |
| **Claim Service (Swagger)** | http://localhost:8081/docs | Interne (`claim-service:8081`) |
| **Assessment Service (Swagger)** | http://localhost:8082/docs | Interne (`assessment-service:8082`) |
| **Jaeger (Traces OpenTelemetry)** | http://localhost:16686 | `kubectl -n observability port-forward svc/jaeger 16686:16686` |
| **Grafana (Métriques & KPIs)** | — | `istioctl dashboard grafana` (importer [`k8s/observability/dashboards/auto-insurance-dashboard.json`](k8s/observability/dashboards/auto-insurance-dashboard.json)) |
| **Kiali (Topologie Mesh & mTLS)** | — | `istioctl dashboard kiali` |

---

## 5. Documentation & Guides du projet

- **Script de soutenance (10 min)** : [`docs/demo-script.md`](docs/demo-script.md)
- **Preuve de résilience (Chaos Engineering)** : [`docs/resilience.md`](docs/resilience.md) & [`scripts/chaos-demo.sh`](scripts/chaos-demo.sh)
- **Déploiement Cloud & Coûts** : [`docs/cloud.md`](docs/cloud.md) & [`scripts/teardown-cloud.sh`](scripts/teardown-cloud.sh)
- **Observabilité (OTel, Jaeger, Prometheus/Grafana/Kiali)** : [`k8s/observability/README.md`](k8s/observability/README.md)
- **Contrat gRPC** : [`protos/policy/v1/policy.proto`](protos/policy/v1/policy.proto)
- **Journal Track M (`monsef`)** : [`docs/suivi/monsef.md`](docs/suivi/monsef.md)
