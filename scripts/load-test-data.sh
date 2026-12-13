#!/usr/bin/env bash
# =============================================================================
# load-test-data.sh - Populate DynamoDB tables with MarginWise demo data
#
# Usage:
#   ./scripts/load-test-data.sh [--region <region>] [--table-prefix <prefix>]
#
# Flags:
#   --region <region>          AWS region for DynamoDB calls. Default: us-east-1
#   --table-prefix <prefix>    Prefix for all table names. Default: (empty)
#                              Example: --table-prefix dev- → dev-marginwise-products-mvp
#
# What this script loads:
#   1. 3 demo coffee shop products into <prefix>marginwise-products-mvp
#   2. Rentability threshold config into <prefix>marginwise-config-mvp
#   3. 2 sample test scenarios into <prefix>marginwise-scenarios-mvp (optional)
#
# Idempotent: re-running safely overwrites existing items via put-item.
#
# Reference: RF-01, Req-1 AC-2
# =============================================================================

set -euo pipefail

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

REGION="us-east-1"
TABLE_PREFIX=""

PRODUCTS_TABLE="marginwise-products-mvp"
CONFIG_TABLE="marginwise-config-mvp"
SCENARIOS_TABLE="marginwise-scenarios-mvp"

# Counters for summary
LOADED=0
FAILED=0

# ---------------------------------------------------------------------------
# Argument parsing
# ---------------------------------------------------------------------------
while [[ $# -gt 0 ]]; do
  case "$1" in
    --region)
      REGION="${2:?'--region requires a value'}"
      shift 2
      ;;
    --table-prefix)
      TABLE_PREFIX="${2:?'--table-prefix requires a value'}"
      shift 2
      ;;
    -h|--help)
      sed -n '2,/^# ====/p' "$0" | grep '^#' | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Unknown flag: $1  (use --help for usage)" >&2
      exit 1
      ;;
  esac
done

# Apply prefix to table names
PRODUCTS_TABLE="${TABLE_PREFIX}${PRODUCTS_TABLE}"
CONFIG_TABLE="${TABLE_PREFIX}${CONFIG_TABLE}"
SCENARIOS_TABLE="${TABLE_PREFIX}${SCENARIOS_TABLE}"

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
log_info()    { echo "[INFO]  $*"; }
log_ok()      { echo "[  OK]  $*"; }
log_error()   { echo "[FAIL]  $*" >&2; }
log_section() { echo ""; echo "── $* ──"; }

# put_item <table> <label> <json>
#   Attempts a DynamoDB put-item. Increments LOADED on success, FAILED on error.
put_item() {
  local table="$1"
  local label="$2"
  local json="$3"

  if aws dynamodb put-item \
      --region "${REGION}" \
      --table-name "${table}" \
      --item "${json}" \
      --output text 2>/dev/null; then
    log_ok "${label}"
    LOADED=$(( LOADED + 1 ))
  else
    log_error "${label}"
    FAILED=$(( FAILED + 1 ))
  fi
}

# ---------------------------------------------------------------------------
# Pre-flight: verify AWS CLI is available
# ---------------------------------------------------------------------------
if ! command -v aws &>/dev/null; then
  echo "ERROR: AWS CLI not found. Install it from https://aws.amazon.com/cli/" >&2
  exit 1
fi

log_info "Region      : ${REGION}"
log_info "Table prefix: '${TABLE_PREFIX}' (empty = default table names)"
log_info "Products    : ${PRODUCTS_TABLE}"
log_info "Config      : ${CONFIG_TABLE}"
log_info "Scenarios   : ${SCENARIOS_TABLE}"

# ---------------------------------------------------------------------------
# 1. Load demo products
#    Values match frontend/src/data/products.json and backend/src/config/constants.js
# ---------------------------------------------------------------------------
log_section "Loading demo products → ${PRODUCTS_TABLE}"

# --- Café Mediano ---
# margin = (2500 - (800+150+400)) / 2500 * 100 = 46 %  → profitable
put_item "${PRODUCTS_TABLE}" "cafe_mediano (Café Mediano)" \
  '{
    "productId":        {"S": "cafe_mediano"},
    "name":             {"S": "Café Mediano"},
    "price":            {"N": "2500"},
    "costInsumos":      {"N": "800"},
    "costEmpaque":      {"N": "150"},
    "costOperativo":    {"N": "400"},
    "commissionPercent":{"N": "0"},
    "commissionFixed":  {"N": "0"},
    "currency":         {"S": "ARS"}
  }'

# --- Medialuna ---
# margin = (1500 - (400+50+150)) / 1500 * 100 ≈ 60 %  → profitable
put_item "${PRODUCTS_TABLE}" "medialuna (Medialuna)" \
  '{
    "productId":        {"S": "medialuna"},
    "name":             {"S": "Medialuna"},
    "price":            {"N": "1500"},
    "costInsumos":      {"N": "400"},
    "costEmpaque":      {"N": "50"},
    "costOperativo":    {"N": "150"},
    "commissionPercent":{"N": "0"},
    "commissionFixed":  {"N": "0"},
    "currency":         {"S": "ARS"}
  }'

# --- Cortado ---
# margin = (2000 - (600+100+300)) / 2000 * 100 = 50 %  → profitable
put_item "${PRODUCTS_TABLE}" "cortado (Cortado)" \
  '{
    "productId":        {"S": "cortado"},
    "name":             {"S": "Cortado"},
    "price":            {"N": "2000"},
    "costInsumos":      {"N": "600"},
    "costEmpaque":      {"N": "100"},
    "costOperativo":    {"N": "300"},
    "commissionPercent":{"N": "0"},
    "commissionFixed":  {"N": "0"},
    "currency":         {"S": "ARS"}
  }'

# ---------------------------------------------------------------------------
# 2. Load rentability thresholds config
#    Thresholds are intentionally not invented by the AI — values come from
#    DEFAULT_RENTABILITY_THRESHOLDS in backend/src/config/constants.js (safe:40, caution:20)
# ---------------------------------------------------------------------------
log_section "Loading rentability thresholds → ${CONFIG_TABLE}"

put_item "${CONFIG_TABLE}" "rentability_thresholds" \
  '{
    "configKey":   {"S": "rentability_thresholds"},
    "safe":        {"N": "40"},
    "caution":     {"N": "20"},
    "description": {"S": "Default rentability classification thresholds"},
    "version":     {"S": "1.0"},
    "updatedAt":   {"S": "'"$(date -u +"%Y-%m-%dT%H:%M:%SZ")"'"}
  }'

# ---------------------------------------------------------------------------
# 3. Load sample test scenarios (optional)
#    These are reference inputs for manual and integration testing.
#    TTL set 30 days out so they expire automatically per template.yaml spec.
# ---------------------------------------------------------------------------
log_section "Loading sample scenarios → ${SCENARIOS_TABLE}"

TTL_30D=$(( $(date +%s) + 30 * 86400 ))

# Scenario A: 20% discount on Café Mediano
# Expected: margin drops from 46% → ~32.5%  → profitable_reduced_margin
put_item "${SCENARIOS_TABLE}" "scenario: cafe_mediano 20% discount" \
  '{
    "scenarioId":      {"S": "test-cafe-mediano-discount-20"},
    "productId":       {"S": "cafe_mediano"},
    "scenarioType":    {"S": "simple_discount"},
    "discountPercent": {"N": "20"},
    "description":     {"S": "20% discount on Café Mediano — reference test for profitable_reduced_margin"},
    "expectedClassification": {"S": "profitable_reduced_margin"},
    "formulaVersion":  {"S": "1.0"},
    "createdAt":       {"S": "'"$(date -u +"%Y-%m-%dT%H:%M:%SZ")"'"},
    "expiresAt":       {"N": "'"${TTL_30D}"'"}
  }'

# Scenario B: 2x1 promotion on Medialuna
# revenue_per_op = 1500, cost_per_op = 600+50+150 = 800*2 = 1200
# Wait — cost_per_op = (400+50+150)*2 = 1200; profit = 1500-1200 = 300; margin = 20%  → profitable_reduced_margin
put_item "${SCENARIOS_TABLE}" "scenario: medialuna 2x1 promotion" \
  '{
    "scenarioId":      {"S": "test-medialuna-2x1"},
    "productId":       {"S": "medialuna"},
    "scenarioType":    {"S": "2x1"},
    "description":     {"S": "2x1 promotion on Medialuna — reference test for 2x1 logic"},
    "expectedClassification": {"S": "profitable_reduced_margin"},
    "formulaVersion":  {"S": "1.0"},
    "createdAt":       {"S": "'"$(date -u +"%Y-%m-%dT%H:%M:%SZ")"'"},
    "expiresAt":       {"N": "'"${TTL_30D}"'"}
  }'

# ---------------------------------------------------------------------------
# 4. Verify data was loaded (read-back check)
# ---------------------------------------------------------------------------
log_section "Verifying loaded data"

VERIFY_FAILED=0

verify_product() {
  local product_id="$1"
  if aws dynamodb get-item \
      --region "${REGION}" \
      --table-name "${PRODUCTS_TABLE}" \
      --key '{"productId": {"S": "'"${product_id}"'"}}' \
      --output text &>/dev/null; then
    log_ok "Verified product: ${product_id}"
  else
    log_error "Could not read back product: ${product_id}"
    VERIFY_FAILED=$(( VERIFY_FAILED + 1 ))
  fi
}

verify_config() {
  local config_key="$1"
  if aws dynamodb get-item \
      --region "${REGION}" \
      --table-name "${CONFIG_TABLE}" \
      --key '{"configKey": {"S": "'"${config_key}"'"}}' \
      --output text &>/dev/null; then
    log_ok "Verified config: ${config_key}"
  else
    log_error "Could not read back config: ${config_key}"
    VERIFY_FAILED=$(( VERIFY_FAILED + 1 ))
  fi
}

verify_product "cafe_mediano"
verify_product "medialuna"
verify_product "cortado"
verify_config  "rentability_thresholds"

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
echo ""
echo "════════════════════════════════════════"
echo " Load summary"
echo "  Items loaded : ${LOADED}"
echo "  Items failed : ${FAILED}"
echo "  Verify errors: ${VERIFY_FAILED}"
echo "════════════════════════════════════════"

TOTAL_ERRORS=$(( FAILED + VERIFY_FAILED ))
if [[ ${TOTAL_ERRORS} -eq 0 ]]; then
  log_info "All demo data loaded and verified successfully."
  exit 0
else
  log_error "${TOTAL_ERRORS} error(s) encountered. Check output above for details."
  exit 1
fi
