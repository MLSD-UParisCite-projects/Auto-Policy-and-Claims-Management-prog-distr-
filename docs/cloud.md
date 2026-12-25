# Déploiement Cloud — Phase 6 (Step 26)

Ce guide explique comment déployer **exactement les mêmes manifests Kubernetes** sur un cluster Cloud public (**GKE Autopilot** recommandé, ou **AKS / EKS**) grâce aux overlays **Kustomize**.

---

## 1. Une seule base, deux environnements (Kustomize Overlays)

| Environnement | Overlay | Réplicas / service | Stockage (`StorageClass`) | Exposition |
| :--- | :--- | :---: | :--- | :--- |
| **Local (Minikube)** | [`k8s/overlays/minikube`](../k8s/overlays/minikube/kustomization.yaml) | `1` (HPA `1 → 2`) | `standard` (hostPath local) | `minikube tunnel` (HTTP) |
| **Cloud (GKE / AKS / EKS)** | [`k8s/overlays/cloud`](../k8s/overlays/cloud/kustomization.yaml) | `2` (HPA `2 → 5`, PDB `minAvailable: 1`) | `standard-rwo` (GKE) / `managed-csi` (AKS) / `gp3` (EKS) | Cloud **LoadBalancer** externe (Gateway API Istio) |

Vérifier les deux overlays sans même toucher un cluster :

```bash
kubectl kustomize k8s/overlays/minikube > /dev/null && echo "Overlay minikube OK"
kubectl kustomize k8s/overlays/cloud    > /dev/null && echo "Overlay cloud OK"
```

---

## 2. Déploiement pas-à-pas sur GKE Autopilot (recommandé)

GKE Autopilot ne demande **aucune gestion de nœuds** et Google Cloud offre **300 \$ de crédit gratuit** pour les nouveaux comptes.

### Étape 1 — Créer le cluster GKE Autopilot

```bash
export GCP_PROJECT="votre-projet-gcp"
export CLUSTER_NAME="auto-insurance-demo"
export REGION="europe-west9"   # Paris

gcloud config set project "${GCP_PROJECT}"

gcloud container clusters create-auto "${CLUSTER_NAME}" \
  --region="${REGION}" \
  --release-channel=regular

gcloud container clusters get-credentials "${CLUSTER_NAME}" --region="${REGION}"
```

*(Équivalents : `az aks create` sur Azure AKS avec `storageClassName: managed-csi`, ou `eksctl create cluster` sur AWS EKS avec `storageClassName: gp3`.)*

### Étape 2 — Installer Kubernetes Gateway API + Istio

```bash
# 1. CRDs Gateway API v1.2.1
kubectl apply -f https://github.com/kubernetes-sigs/gateway-api/releases/download/v1.2.1/standard-install.yaml

# 2. Installer Istio (profil default : istiod + ingress gateway)
istioctl install --set profile=default -y

# 3. (Optionnel pour la démo Observabilité/Chaos) Installer Prometheus, Grafana et Kiali
ISTIO_VERSION="release-1.24"
kubectl apply -f "https://raw.githubusercontent.com/istio/istio/${ISTIO_VERSION}/samples/addons/prometheus.yaml"
kubectl apply -f "https://raw.githubusercontent.com/istio/istio/${ISTIO_VERSION}/samples/addons/grafana.yaml"
kubectl apply -f "https://raw.githubusercontent.com/istio/istio/${ISTIO_VERSION}/samples/addons/kiali.yaml"
```

### Étape 3 — Créer les Secrets Kubernetes (jamais dans Git !)

```bash
# Créer le namespace d'abord
kubectl apply -f k8s/infra/namespace.yaml

# Générer les secrets à partir de .env.k8s (copié depuis .env.k8s.example)
kubectl -n auto-insurance create secret generic db-credentials \
  --from-literal=POSTGRES_USER=postgres \
  --from-literal=POSTGRES_PASSWORD="$(openssl rand -base64 24)"

kubectl -n auto-insurance create secret generic jwt-secret \
  --from-literal=JWT_SECRET="$(openssl rand -hex 32)"

kubectl -n auto-insurance create secret generic ai-api-keys \
  --from-literal=ANTHROPIC_API_KEY="" \
  --from-literal=GEMINI_API_KEY=""
```

### Étape 4 — Déployer toute la plateforme avec l'overlay Cloud

1. Dans [`k8s/overlays/cloud/kustomization.yaml`](../k8s/overlays/cloud/kustomization.yaml), décommenter le bloc `images:` avec l'adresse publique de vos images (GHCR ou Docker Hub, tag `2.0.0`).
2. Appliquer l'overlay :

```bash
kubectl apply -k k8s/overlays/cloud

# Suivre le démarrage de tous les pods (attendre 2/2 Running = app + sidecar Istio)
kubectl -n auto-insurance get pods -w
```

### Étape 5 — Récupérer l'URL publique et valider

```bash
# Récupérer l'IP publique attribuée par le LoadBalancer Cloud à la Gateway Istio
PUBLIC_IP=$(kubectl -n auto-insurance get gateway public -o jsonpath='{.status.addresses[0].value}')
echo "Application publique : http://${PUBLIC_IP}"

# Vérifier l'API (doit répondre 401 application/problem+json)
curl -i "http://${PUBLIC_IP}/api/v1/auth/me"

# Vérifier l'interface React (doit répondre 200 text/html)
curl -I "http://${PUBLIC_IP}/"
```

*(Si vous attachez un nom de domaine + certificat TLS sur la Gateway, passez `COOKIE_SECURE="true"` dans `k8s/overlays/cloud/patch-cloud.yaml`.)*

---

## 3. Estimation des coûts (GKE Autopilot — région `europe-west9`)

| Ressource | Volume estimé (overlay `cloud`) | Coût horaire estimé | Coût pour 4h de démo/répétition |
| :--- | :--- | :---: | :---: |
| Frais de gestion cluster GKE Autopilot | 1 cluster (1er cluster gratuit via crédit GKE) | ~0,10 \$/h | ~0,40 \$ |
| Pods applicatifs + infra + observabilité | ~2,5 vCPU / ~4,5 GiB RAM (2 réplicas × 4 services + Postgres/Redis/Jaeger/OTel) | ~0,25 \$/h | ~1,00 \$ |
| Cloud LoadBalancer externe (Gateway Istio) | 1 forwarding rule | ~0,025 \$/h | ~0,10 \$ |
| Persistent Disks (`standard-rwo`) | 11 GiB (5 Gi Postgres + 1 Gi Redis + 5 Gi Photos) | < 0,01 \$/h | < 0,04 \$ |
| **Total estimé** | | **~0,38 \$/h** | **< 2,00 \$** |

---

## 4. Suppression obligatoire après la démonstration (`teardown`)

> **IMPORTANT :** Toujours détruire le cluster dès la fin de la démonstration ou des répétitions pour ne pas consommer le crédit Cloud.

```bash
export GCP_PROJECT="votre-projet-gcp"
export CLUSTER_NAME="auto-insurance-demo"
export REGION="europe-west9"

./scripts/teardown-cloud.sh
```

Le script supprime d'abord la `Gateway` (pour libérer le LoadBalancer), puis les namespaces et PVC, puis le cluster GKE, et liste les éventuels disques ou forwarding rules résiduels.

---

## 5. Captures d'écran de preuve (à ajouter lors du déploiement Cloud)

- `docs/screenshots/cloud-public-url.png` — Navigateur ouvert sur `http://<PUBLIC_IP>` (login + dashboard KPIs).
- `docs/screenshots/cloud-pods.png` — Sortie de `kubectl -n auto-insurance get pods,gateway,hpa` montrant `2/2 Running` et l'IP publique.
- `docs/screenshots/cloud-kiali.png` — Graphe Kiali en direct sur le cluster Cloud avec mTLS `STRICT` actif.
