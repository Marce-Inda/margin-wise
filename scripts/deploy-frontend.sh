#!/usr/bin/env bash
# =============================================================================
# deploy-frontend.sh - MarginWise frontend deployment script
#
# Usage:
#   ./scripts/deploy-frontend.sh [--env <environment>] [--skip-verify]
#
# Flags:
#   --env <env>      Target environment (dev|staging|prod). Default: dev
#   --skip-verify    Skip the post-deploy connectivity check
#
# Required environment variables (via .env or shell):
#   S3_BUCKET_NAME               - S3 bucket for frontend assets
#   API_BASE_URL                 - API Gateway endpoint (injected into app)
#
# Optional environment variables:
#   CLOUDFRONT_DISTRIBUTION_ID   - If set, the CloudFront cache is invalidated
#   AWS_REGION                   - AWS region (default: us-east-1)
#   CLOUDFRONT_DOMAIN            - Custom domain for output (falls back to CF URL)
#
# The script reads .env.deployed (written by deploy-backend.sh) if present,
# so running deploy-backend.sh first populates API_BASE_URL automatically.
#
# Reference: Req-19 AC-2, Req-26
# =============================================================================

set -euo pipefail

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
FRONTEND_DIR="${PROJECT_ROOT}/frontend"
SRC_DIR="${FRONTEND_DIR}/src"
DIST_DIR="${FRONTEND_DIR}/dist"
ENV_FILE="${PROJECT_ROOT}/.env"
DEPLOYED_ENV_FILE="${PROJECT_ROOT}/.env.deployed"

ENVIRONMENT="dev"
SKIP_VERIFY=false

# ---------------------------------------------------------------------------
# Argument parsing
# ---------------------------------------------------------------------------
while [[ $# -gt 0 ]]; do
  case "$1" in
    --env)
      ENVIRONMENT="${2:?--env requires a value (dev|staging|prod)}"
      shift 2
      ;;
    --skip-verify)
      SKIP_VERIFY=true
      shift
      ;;
    *)
      echo "Unknown argument: $1" >&2
      echo "Usage: $0 [--env <dev|staging|prod>] [--skip-verify]" >&2
      exit 1
      ;;
  esac
done

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
section() {
  echo ""
  echo "============================================================"
  echo "  $*"
  echo "============================================================"
}

check_command() {
  if ! command -v "$1" &>/dev/null; then
    echo "ERROR: '$1' is not installed or not in PATH." >&2
    exit 1
  fi
}

require_var() {
  local var_name="$1"
  local var_value="${!var_name:-}"
  if [[ -z "${var_value}" ]]; then
    echo "ERROR: Required variable '${var_name}' is not set." >&2
    echo "       Set it in .env, .env.deployed, or export it before running this script." >&2
    exit 1
  fi
}

# ---------------------------------------------------------------------------
# 0. Prerequisites check
# ---------------------------------------------------------------------------
section "0/6  Checking prerequisites"

check_command aws
check_command node
check_command npm
check_command curl

echo "OK  aws    $(aws --version 2>&1 | head -1)"
echo "OK  node   $(node --version)"
echo "OK  npm    $(npm --version)"

# ---------------------------------------------------------------------------
# 1. Load environment variables
# ---------------------------------------------------------------------------
section "1/6  Loading environment variables"

load_env_file() {
  local file="$1"
  if [[ -f "${file}" ]]; then
    echo "Loading variables from ${file}"
    while IFS='=' read -r key value; do
      [[ -z "$key" || "$key" == \#* ]] && continue
      # Strip inline comment, then leading/trailing whitespace and surrounding quotes
      value="$(echo "${value%%#*}" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' \
                                         -e 's/^"//' -e 's/"$//' \
                                         -e "s/^'//" -e "s/'$//")"
      # Only set if not already in environment (shell env takes precedence)
      if [[ -z "${!key:-}" ]]; then
        export "${key}=${value}"
      fi
    done < <(grep -v '^\s*$' "${file}" || true)
  fi
}

# Load in order: .env first, then .env.deployed for deployed resource values.
# .env.deployed is written by deploy-backend.sh and contains DEPLOYED_API_ENDPOINT.
load_env_file "${ENV_FILE}"
load_env_file "${DEPLOYED_ENV_FILE}"

# Resolve variables with defaults
AWS_REGION="${AWS_REGION:-us-east-1}"

# API_BASE_URL may come directly from the env or from the backend deploy record
if [[ -z "${API_BASE_URL:-}" && -n "${DEPLOYED_API_ENDPOINT:-}" ]]; then
  API_BASE_URL="${DEPLOYED_API_ENDPOINT}"
  echo "Using DEPLOYED_API_ENDPOINT as API_BASE_URL: ${API_BASE_URL}"
fi

# Validate required variables after loading
require_var S3_BUCKET_NAME
require_var API_BASE_URL

# Optional variables
CLOUDFRONT_DISTRIBUTION_ID="${CLOUDFRONT_DISTRIBUTION_ID:-}"
CLOUDFRONT_DOMAIN="${CLOUDFRONT_DOMAIN:-}"

echo ""
echo "  Environment              : ${ENVIRONMENT}"
echo "  AWS region               : ${AWS_REGION}"
echo "  S3 bucket                : ${S3_BUCKET_NAME}"
echo "  API base URL             : ${API_BASE_URL}"
echo "  CloudFront distribution  : ${CLOUDFRONT_DISTRIBUTION_ID:-<not set, skipping invalidation>}"

# ---------------------------------------------------------------------------
# 2. Install dependencies (if needed)
# ---------------------------------------------------------------------------
section "2/6  Installing frontend dependencies"

if [[ -f "${FRONTEND_DIR}/package.json" ]]; then
  npm install --prefix "${FRONTEND_DIR}" --prefer-offline
  echo "[OK]  npm install complete"
else
  echo "No package.json found in ${FRONTEND_DIR}; skipping npm install"
fi

# ---------------------------------------------------------------------------
# 3. Build frontend — copy assets to dist/ and inject APP_CONFIG
# ---------------------------------------------------------------------------
section "3/6  Building frontend"

# Start with a clean dist/
rm -rf "${DIST_DIR}"
mkdir -p "${DIST_DIR}/js"

echo "Copying source assets from ${SRC_DIR} to ${DIST_DIR} ..."
cp -r "${SRC_DIR}/." "${DIST_DIR}/"

# Generate runtime config file so api.js picks up window.APP_CONFIG.apiBaseUrl
# without a build-time bundler. The file is loaded before api.js in index.html.
CONFIG_JS="${DIST_DIR}/js/config.js"
cat > "${CONFIG_JS}" <<CONFIGEOF
// Auto-generated by scripts/deploy-frontend.sh — do not edit manually
// Generated: $(date -u +"%Y-%m-%dT%H:%M:%SZ")
// Environment: ${ENVIRONMENT}
window.APP_CONFIG = {
  apiBaseUrl: "${API_BASE_URL}",
  environment: "${ENVIRONMENT}",
  version: "$(node -p "require('${FRONTEND_DIR}/package.json').version" 2>/dev/null || echo '0.1.0')"
};
CONFIGEOF

echo "[OK]  Generated ${CONFIG_JS}"

# Inject <script src="js/config.js"> into index.html BEFORE the other scripts.
# The api.js constructor reads window.APP_CONFIG on first call, so config.js
# must execute before any deferred script that creates an APIClient instance.
INDEX_HTML="${DIST_DIR}/index.html"
if grep -q 'js/config.js' "${INDEX_HTML}"; then
  echo "(config.js already referenced in index.html — skipping injection)"
else
  # Insert the config script tag immediately before the first <script tag
  sed -i 's|<script src="js/formatter.js"|<script src="js/config.js"><\/script>\n    <script src="js/formatter.js"|' "${INDEX_HTML}"
  echo "[OK]  Injected <script src=\"js/config.js\"> into index.html"
fi

echo "[OK]  Build complete — assets in ${DIST_DIR}"

# ---------------------------------------------------------------------------
# 4. Deploy to S3
# ---------------------------------------------------------------------------
section "4/6  Syncing assets to S3"

echo "aws s3 sync ${DIST_DIR} s3://${S3_BUCKET_NAME} --delete"

aws s3 sync "${DIST_DIR}" "s3://${S3_BUCKET_NAME}" \
  --delete \
  --region "${AWS_REGION}" \
  --cache-control "no-cache, no-store, must-revalidate" \
  --exclude "*.html"

# HTML files get shorter TTL so index.html is never stale
aws s3 sync "${DIST_DIR}" "s3://${S3_BUCKET_NAME}" \
  --delete \
  --region "${AWS_REGION}" \
  --cache-control "max-age=0, no-cache" \
  --include "*.html" \
  --exclude "*"

echo "[OK]  S3 sync complete"

# ---------------------------------------------------------------------------
# 5. Invalidate CloudFront cache (if distribution ID is set)
# ---------------------------------------------------------------------------
section "5/6  CloudFront cache invalidation"

if [[ -n "${CLOUDFRONT_DISTRIBUTION_ID}" ]]; then
  echo "Invalidating CloudFront distribution: ${CLOUDFRONT_DISTRIBUTION_ID}"

  INVALIDATION_ID="$(
    aws cloudfront create-invalidation \
      --distribution-id "${CLOUDFRONT_DISTRIBUTION_ID}" \
      --paths "/*" \
      --query "Invalidation.Id" \
      --output text
  )"

  echo "[OK]  Invalidation created: ${INVALIDATION_ID}"
  echo "      Cache will clear within 1–2 minutes (invalidation propagates globally)"
else
  echo "(CLOUDFRONT_DISTRIBUTION_ID not set — skipping cache invalidation)"
  echo " Tip: Set CLOUDFRONT_DISTRIBUTION_ID in .env to enable automatic invalidation."
fi

# ---------------------------------------------------------------------------
# 6. Determine frontend URL
# ---------------------------------------------------------------------------
section "6/6  Frontend URL"

FRONTEND_URL=""

if [[ -n "${CLOUDFRONT_DISTRIBUTION_ID}" ]]; then
  if [[ -n "${CLOUDFRONT_DOMAIN}" ]]; then
    FRONTEND_URL="https://${CLOUDFRONT_DOMAIN}"
  else
    # Retrieve the CloudFront domain name from AWS
    CF_DOMAIN="$(
      aws cloudfront get-distribution \
        --id "${CLOUDFRONT_DISTRIBUTION_ID}" \
        --query "Distribution.DomainName" \
        --output text 2>/dev/null || echo ""
    )"
    if [[ -n "${CF_DOMAIN}" ]]; then
      FRONTEND_URL="https://${CF_DOMAIN}"
    fi
  fi
fi

# Fall back to S3 website endpoint if no CloudFront domain was resolved
if [[ -z "${FRONTEND_URL}" ]]; then
  FRONTEND_URL="http://${S3_BUCKET_NAME}.s3-website-${AWS_REGION}.amazonaws.com"
fi

echo "  Frontend URL: ${FRONTEND_URL}"

# ---------------------------------------------------------------------------
# 7. Verify deployment
# ---------------------------------------------------------------------------
if [[ "${SKIP_VERIFY}" == false ]]; then
  echo ""
  echo "Verifying deployment: GET ${FRONTEND_URL}"

  HTTP_STATUS="$(
    curl --silent --output /dev/null \
         --write-out "%{http_code}" \
         --max-time 15 \
         --location \
         "${FRONTEND_URL}" || echo "000"
  )"

  if [[ "${HTTP_STATUS}" == "200" ]]; then
    echo "[OK]  Frontend responded HTTP ${HTTP_STATUS} — deployment healthy"
  elif [[ "${HTTP_STATUS}" == "000" ]]; then
    echo "WARNING: curl could not reach ${FRONTEND_URL} (network error or timeout)." >&2
    echo "         Assets were uploaded; verify the URL manually in your browser." >&2
  else
    echo "WARNING: Frontend returned HTTP ${HTTP_STATUS}." >&2
    echo "         Assets were uploaded; check S3/CloudFront configuration if unexpected." >&2
  fi
else
  echo "(--skip-verify set — skipping connectivity check)"
fi

# ---------------------------------------------------------------------------
# Done
# ---------------------------------------------------------------------------
echo ""
echo "============================================================"
echo "  Frontend deployment complete"
echo "  URL         : ${FRONTEND_URL}"
echo "  S3 bucket   : ${S3_BUCKET_NAME}"
echo "  API backend : ${API_BASE_URL}"
if [[ -n "${CLOUDFRONT_DISTRIBUTION_ID}" ]]; then
  echo "  CloudFront  : ${CLOUDFRONT_DISTRIBUTION_ID}"
fi
echo "============================================================"
echo ""
