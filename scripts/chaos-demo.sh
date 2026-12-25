#!/usr/bin/env bash
# ==============================================================================
# Chaos Engineering Demo — Preuve de résilience Istio (Step 25)
# Usage :
#   ./scripts/chaos-demo.sh delay   # Latence 3s sur 50 % des appels policy-service
#   ./scripts/chaos-demo.sh abort   # HTTP 503 sur 30 % des appels policy-service
#   ./scripts/chaos-demo.sh all     # Exécute delay puis abort
#
# Variables d'environnement optionnelles :
#   BASE_URL     (défaut: http://127.0.0.1)     URL de la Gateway publique
#   NAMESPACE    (défaut: auto-insurance)       Namespace Kubernetes
#   DURATION     (défaut: 30s)                  Durée de chaque tir `hey`
#   CONCURRENCY  (défaut: 10)                   Requêtes concurrentes `hey`
#   AUTH_USER    (défaut: admin)                Utilisateur de démo
#   AUTH_PASS    (défaut: admin123)             Mot de passe de démo
# ==============================================================================
set -euo pipefail

MODE="${1:-delay}"
BASE_URL="${BASE_URL:-http://127.0.0.1}"
NAMESPACE="${NAMESPACE:-auto-insurance}"
DURATION="${DURATION:-30s}"
CONCURRENCY="${CONCURRENCY:-10}"
AUTH_USER="${AUTH_USER:-admin}"
AUTH_PASS="${AUTH_PASS:-admin123}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
NORMAL_VS="${REPO_ROOT}/service-mesh/virtual-services.yaml"
COOKIE_JAR="$(mktemp)"

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "[ERROR] Commande requise introuvable : $1" >&2
    if [ "$1" = "hey" ]; then
      echo "        Installer hey : go install github.com/rakyll/hey@latest  (ou brew install hey)" >&2
    fi
    exit 1
  fi
}

cleanup() {
  echo ""
  echo ">>> [CLEANUP] Restauration de la configuration Istio nominale..."
  kubectl apply -f "${NORMAL_VS}" >/dev/null 2>&1 || true
  rm -f "${COOKIE_JAR}"
  echo ">>> [CLEANUP] Terminé — trafic normal rétabli."
}
trap cleanup EXIT

login_and_get_cookie_header() {
  local status
  status=$(curl -sS -o /dev/null -w "%{http_code}" -c "${COOKIE_JAR}" \
    -X POST "${BASE_URL}/api/v1/auth/login" \
    -H "Content-Type: application/json" \
    -d "{\"username\":\"${AUTH_USER}\",\"password\":\"${AUTH_PASS}\"}")

  if [ "${status}" != "200" ]; then
    echo "[ERROR] Échec de connexion sur ${BASE_URL}/api/v1/auth/login (HTTP ${status})" >&2
    exit 1
  fi

  local token
  token=$(awk '$6 == "access_token" {print $7}' "${COOKIE_JAR}" | tail -n 1)
  if [ -z "${token}" ]; then
    echo "[ERROR] Cookie access_token introuvable après login." >&2
    exit 1
  fi
  echo "access_token=${token}"
}

run_load_phase() {
  local label="$1"
  local url="$2"
  local cookie_header="$3"
  local out_file
  out_file="$(mktemp)"

  echo ""
  echo "------------------------------------------------------------------------------"
  echo "  PHASE : ${label}"
  echo "  Cible : ${url} | Durée : ${DURATION} | Concurrence : ${CONCURRENCY}"
  echo "------------------------------------------------------------------------------"

  hey -z "${DURATION}" -c "${CONCURRENCY}" -H "Cookie: ${cookie_header}" "${url}" | tee "${out_file}"

  # Calcul synthétique du ratio succès (2xx) vs erreurs (5xx / timeout)
  awk '
    /\[200\]/ { ok += $2 }
    /\[201\]/ { ok += $2 }
    /\[503\]/ { e503 += $2 }
    /\[504\]/ { e504 += $2 }
    /\[500\]/ { e500 += $2 }
    /\[502\]/ { e502 += $2 }
    END {
      err = e503 + e504 + e500 + e502;
      total = ok + err;
      if (total > 0) {
        printf "\n  => Résumé HTTP : Total=%d | 2xx=%d (%.1f%%) | 5xx=%d (%.1f%%) [503=%d, 504=%d, 502=%d, 500=%d]\n",
          total, ok, (100.0*ok)/total, err, (100.0*err)/total, e503, e504, e502, e500;
      }
    }
  ' "${out_file}"

  rm -f "${out_file}"
}

probe_claim_fallback() {
  local cookie_header="$1"
  local idem_key
  idem_key="chaos-$(date +%s)-$RANDOM"
  echo ""
  echo ">>> [CHECK] Vérification du fallback RFC 9457 (claim-service -> gRPC policy-service deadline 2s)..."
  curl -sS -i -X POST "${BASE_URL}/api/v1/claims" \
    -H "Cookie: ${cookie_header}" \
    -H "Content-Type: application/json" \
    -H "Idempotency-Key: ${idem_key}" \
    -d '{"policyId":"POL-2026-001","incidentDate":"2026-12-20","description":"Test chaos deadline gRPC policy-service","claimedAmount":950,"atFault":false}' \
    | head -n 20 || true
  echo ""
}

inspect_circuit_breaker() {
  if command -v istioctl >/dev/null 2>&1; then
    echo ""
    echo ">>> [CIRCUIT BREAKER] État des endpoints policy-service vus par api-gateway :"
    istioctl proxy-config endpoints deploy/api-gateway -n "${NAMESPACE}" \
      --cluster "outbound|8080|v1|policy-service.${NAMESPACE}.svc.cluster.local" || true
  else
    echo ">>> [INFO] istioctl non installé localement — consultez Kiali (arêtes rouges / outlier detection)."
  fi
}

run_experiment() {
  local exp="$1"
  local fault_file="${REPO_ROOT}/service-mesh/chaos/fault-${exp}.yaml"
  if [ ! -f "${fault_file}" ]; then
    echo "[ERROR] Fichier de faute introuvable : ${fault_file}" >&2
    exit 1
  fi

  local cookie_header
  cookie_header="$(login_and_get_cookie_header)"
  local target_url="${BASE_URL}/api/v1/policies"

  echo "=============================================================================="
  echo "  CHAOS EXPERIMENT : ${exp^^} (${fault_file})"
  echo "=============================================================================="

  # 1. BEFORE — Baseline nominale
  kubectl apply -f "${NORMAL_VS}" >/dev/null
  sleep 2
  run_load_phase "BEFORE (${exp}) — Trafic nominal" "${target_url}" "${cookie_header}"

  # 2. DURING — Injection de la faute Istio
  echo ""
  echo ">>> [INJECT] Application de ${fault_file}..."
  kubectl apply -f "${fault_file}"
  sleep 2
  run_load_phase "DURING (${exp}) — Faute Istio active" "${target_url}" "${cookie_header}"

  if [ "${exp}" = "delay" ]; then
    probe_claim_fallback "${cookie_header}"
  elif [ "${exp}" = "abort" ]; then
    inspect_circuit_breaker
  fi

  # 3. AFTER — Suppression de la faute et retour à la normale
  echo ""
  echo ">>> [RECOVER] Retrait de la faute et restauration de ${NORMAL_VS}..."
  kubectl apply -f "${NORMAL_VS}"
  sleep 5
  run_load_phase "AFTER (${exp}) — Retour à la normale" "${target_url}" "${cookie_header}"
}

require_cmd kubectl
require_cmd curl
require_cmd hey

case "${MODE}" in
  delay|abort)
    run_experiment "${MODE}"
    ;;
  all)
    run_experiment delay
    run_experiment abort
    ;;
  *)
    echo "Usage: $0 {delay|abort|all}" >&2
    exit 1
    ;;
esac
