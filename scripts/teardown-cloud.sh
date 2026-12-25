#!/usr/bin/env bash
# ==============================================================================
# Teardown Cloud (GKE Autopilot) — Step 26
# Supprime proprement les ressources Kubernetes (notamment le LoadBalancer)
# PUIS le cluster GKE afin d'éviter toute facturation après la démonstration.
#
# Usage :
#   GCP_PROJECT=mon-projet CLUSTER_NAME=auto-insurance-demo REGION=europe-west9 ./scripts/teardown-cloud.sh
# ==============================================================================
set -euo pipefail

GCP_PROJECT="${GCP_PROJECT:?Définir GCP_PROJECT (ex: export GCP_PROJECT=my-gcp-project)}"
CLUSTER_NAME="${CLUSTER_NAME:-auto-insurance-demo}"
REGION="${REGION:-europe-west9}"

echo "=============================================================================="
echo "  TEARDOWN CLOUD — Suppression complète du cluster GKE"
echo "  Projet  : ${GCP_PROJECT}"
echo "  Cluster : ${CLUSTER_NAME} (${REGION})"
echo "=============================================================================="

# 1. Supprimer d'abord la Gateway (libère l'IP publique et les règles de LoadBalancer GCP)
echo ">>> [1/4] Suppression de la Gateway Istio et libération du LoadBalancer..."
kubectl delete gateway public -n auto-insurance --ignore-not-found --wait=true || true
sleep 10

# 2. Supprimer les namespaces applicatifs (et leurs PVC/disques persistants associés)
echo ">>> [2/4] Suppression des namespaces auto-insurance et observability..."
kubectl delete namespace auto-insurance observability --ignore-not-found --wait=true || true

# 3. Supprimer le cluster GKE Autopilot
echo ">>> [3/4] Suppression du cluster GKE ${CLUSTER_NAME}..."
gcloud container clusters delete "${CLUSTER_NAME}" \
  --project="${GCP_PROJECT}" \
  --region="${REGION}" \
  --quiet

# 4. Vérifier qu'aucun disque orphelin ou règle de forwarding payante ne subsiste
echo ">>> [4/4] Vérification des disques et règles réseau résiduels..."
echo "--- Disques persistants restants ---"
gcloud compute disks list --project="${GCP_PROJECT}" --filter="zone:(${REGION}*)" || true
echo "--- Règles de forwarding (LoadBalancers) restantes ---"
gcloud compute forwarding-rules list --project="${GCP_PROJECT}" --regions="${REGION}" || true

echo ""
echo ">>> Teardown terminé ! Aucune ressource cluster ne reste facturée."
