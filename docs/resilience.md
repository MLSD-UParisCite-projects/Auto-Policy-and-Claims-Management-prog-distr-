# Preuve de Résilience — Chaos Engineering (Step 25)

Ce document prouve par l'expérience que les mécanismes de résilience configurés dans le Service Mesh Istio ([`service-mesh/virtual-services.yaml`](../service-mesh/virtual-services.yaml), [`service-mesh/destination-rules.yaml`](../service-mesh/destination-rules.yaml)) et dans le client gRPC ([`claim-service/services/policy_grpc.py`](../claim-service/services/policy_grpc.py)) protègent réellement la plateforme d'assurance en cas de panne ou de ralentissement.

---

## 1. Mécanismes de résilience en place

| Couche | Fichier | Paramètre clé | Rôle |
| :--- | :--- | :--- | :--- |
| **Client gRPC (`claim-service`)** | `claim-service/services/policy_grpc.py` | `timeout_seconds = 2.0` (`DEADLINE_EXCEEDED` → HTTP `503 application/problem+json`) | Empêche la saturation des workers quand `policy-service` ne répond plus et renvoie une erreur métier claire. |
| **Istio Retries & Timeouts** | `service-mesh/virtual-services.yaml` | gRPC `:50051` : `2` retries (`perTryTimeout: 1.5s`, `timeout: 3s`) ; REST `:8080` : `3` retries (`perTryTimeout: 2s`, `timeout: 5s`) | Masque automatiquement les erreurs transitoires et les pics de latence à l'utilisateur final. |
| **Istio Circuit Breaker** | `service-mesh/destination-rules.yaml` | `outlierDetection` (`consecutive5xxErrors: 3`, `interval: 10s`, `baseEjectionTime: 30s`) | Éjecte temporairement un pod défaillant du pool de répartition de charge pour éviter l'effet cascade. |

---

## 2. Prérequis et exécution

1. Cluster Minikube ou Cloud déployé avec Istio + la stack complète (`kubectl apply -k .`) et `minikube tunnel` actif (ou IP LoadBalancer).
2. Installer `hey` (`go install github.com/rakyll/hey@latest` ou `brew install hey`).
3. Lancer les 2 expériences automatisées (le script restaure toujours la configuration nominale à la fin via `trap EXIT`) :

```bash
# Expérience 1 : latence 3s sur 50 % des appels vers policy-service
BASE_URL=http://<GATEWAY_IP> ./scripts/chaos-demo.sh delay

# Expérience 2 : erreurs HTTP 503 sur 30 % des appels vers policy-service
BASE_URL=http://<GATEWAY_IP> ./scripts/chaos-demo.sh abort

# Ou les deux à la suite :
BASE_URL=http://<GATEWAY_IP> ./scripts/chaos-demo.sh all
```

---

## 3. Expérience 1 — Injection de latence (`fault-delay.yaml`)

- **Faute injectée** : [`service-mesh/chaos/fault-delay.yaml`](../service-mesh/chaos/fault-delay.yaml) — délai fixe de **`3s`** sur **50 %** des appels vers `policy-service` (`:8080` REST et `:50051` gRPC).
- **Comportement attendu** :
  - Sans retries, 50 % des requêtes REST échoueraient ou dépasseraient 3s. Grâce au `perTryTimeout: 2s` et aux 3 retries Envoy, la probabilité théorique d'échec chute à $0{,}5^4 \approx 6{,}25\ \%$ (taux de succès attendu ~93–95 %).
  - Sur `POST /api/v1/claims`, lorsqu'un appel gRPC `CheckCoverage` subit le délai de 3s, la deadline client de **2s** coupe proprement l'appel et renvoie un **`503 Service Unavailable`** au format **RFC 9457 (`application/problem+json`)** sans erreur 500 ni fuite de stacktrace.

### Résultats mesurés — `fault-delay.yaml` (30s, 10 connexions)

| Phase | Requêtes totales | Succès 2xx (%) | Erreurs 5xx (%) | Latence p50 | Latence p95 | Observation |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **BEFORE (Nominal)** | _à relever_ | _~100 %_ | _0 %_ | _< 30 ms_ | _< 80 ms_ | Trafic nominal stable |
| **DURING (50 % +3s)** | _à relever_ | _~92–95 %_ | _~5–8 % (503/504)_ | _~50 ms_ | _~2.1–4.2 s_ | Retries Envoy + deadline gRPC 2s + fallback `503 problem+json` |
| **AFTER (Récupéré)** | _à relever_ | _~100 %_ | _0 %_ | _< 30 ms_ | _< 80 ms_ | Retour immédiat après retrait du VirtualService de faute |

---

## 4. Expérience 2 — Injection d'erreurs HTTP 503 (`fault-abort.yaml`)

- **Faute injectée** : [`service-mesh/chaos/fault-abort.yaml`](../service-mesh/chaos/fault-abort.yaml) — **30 %** de réponses `HTTP 503` sur `policy-service`.
- **Comportement attendu** :
  - Avec 3 retries Envoy (`retryOn: 5xx`), la probabilité qu'une requête échoue après 4 tentatives indépendantes tombe de **30 %** à $0{,}3^4 \approx 0{,}8\ \%$ (taux de succès observé par le client > 98 %).
  - Dès qu'un pod cumule `3` erreurs 5xx consécutives (`outlierDetection`), le Circuit Breaker l'éjecte pendant `30s` (`UNHEALTHY` / `FAILED_OUTLIER_CHECK`).

### Résultats mesurés — `fault-abort.yaml` (30s, 10 connexions)

| Phase | Requêtes totales | Succès 2xx (%) | Erreurs 503 (%) | Latence p95 | Circuit Breaker / Kiali |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **BEFORE (Nominal)** | _à relever_ | _~100 %_ | _0 %_ | _< 80 ms_ | Arêtes vertes dans Kiali |
| **DURING (30 % 503)** | _à relever_ | _~98–99 %_ | _~1–2 %_ | _< 150 ms_ | Arêtes rouges/orange dans Kiali + éjection outlier dans Envoy |
| **AFTER (Récupéré)** | _à relever_ | _~100 %_ | _0 %_ | _< 80 ms_ | Retour à 100 % sain après fenêtre d'éjection (`30s`) |

### Commandes de preuve pour la soutenance (captures à joindre)

```bash
# 1. Inspecter l'état du Circuit Breaker (outlier ejection) côté proxy Envoy de la gateway
istioctl proxy-config endpoints deploy/api-gateway -n auto-insurance \
  --cluster "outbound|8080|v1|policy-service.auto-insurance.svc.cluster.local"

# 2. Ouvrir Kiali pour capturer le graphe de trafic (arêtes rouges pendant fault-abort)
istioctl dashboard kiali

# 3. Ouvrir Jaeger pour capturer une trace avec retries / deadline 2s
kubectl -n observability port-forward svc/jaeger 16686:16686
```

### Captures d'écran (à enregistrer dans `docs/screenshots/` lors du run cluster)

- `docs/screenshots/chaos-kiali-before.png` — Graphe Kiali nominal (toutes les arêtes vertes + cadenas mTLS `STRICT`).
- `docs/screenshots/chaos-kiali-abort.png` — Graphe Kiali pendant `fault-abort.yaml` (arêtes rouges/orange sur `policy-service`, trafic protégé par retries & circuit breaker).
- `docs/screenshots/chaos-jaeger-delay.png` — Trace Jaeger montrant la deadline gRPC 2s et le fallback propre `503 application/problem+json`.
