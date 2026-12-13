#!/usr/bin/env bash
# =============================================================================
# deploy-backend.sh - MarginWise backend deployment script
#
# Usage:
#   ./scripts/deploy-backend.sh [--guided] [--env <environment>]
#
# Flags:
#   --guided     Run `sam deploy --guided` for first-time interactive setup
#   --env <env>  Target environment (dev|staging|prod). Default: dev
#
# Reference: Req-17 AC-6
# =============================================================================

set -euo pipefail

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
BACKEND_DIR="${PROJECT_ROOT}/backend"
ENV_FILE="${PROJECT_ROOT}/.env"
DEPLOYED_ENV_FILE="${PROJECT_ROOT}/.env.deployed"

GUIDED=false
ENVIRONMENT="dev"

# ---------------------------------------------------------------------------
# Argument parsing
# ---------------------------------------------------------------------------
while [[ $# -gt 0 ]]; do
  case "$1" in
    --guided)
      GUIDED=true
      shift
      ;;
    --env)
      ENVIRONMENT="${2:?--env requires a value (dev|staging|prod)}"
      shift 2
      ;;
    *)
      echo "Unknown argument: $1" >&2
      echo "Usage: $0 [--guided] [--env <dev|staging|prod>]" >&2
      exit 1
      ;;
  esac
done

STACK_NAME="marginwise-${ENVIRONMENT}"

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

# ---------------------------------------------------------------------------
# 0. Prerequisites check
# ---------------------------------------------------------------------------
section "0/6  Checking prerequisites"

check_command aws
check_command sam
check_command node
check_command npm
check_command curl

echo "OK  aws    $(aws --version 2>&1 | head -1)"
echo "OK  sam    $(sam --version)"
echo "OK  node   $(node --version)"
echo "OK  npm    $(npm --version)"

# ---------------------------------------------------------------------------
# 1. Load .env (project root)
# ---------------------------------------------------------------------------
section "1/6  Loading environment variables"

if [[ -f "${ENV_FILE}" ]]; then
  echo "Loading variables from ${ENV_FILE}"
  # Export each non-comment, non-blank line; use sed to strip quotes and comments
  while IFS='=' read -r key value; do
    [[ -z "$key" || "$key" == \#* ]] && continue
    # Strip inline comment, then leading/trailing whitespace and surrounding quotes
    value="$(echo "${value%%#*}" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' \
                                       -e 's/^"//' -e 's/"$//' \
                                       -e "s/^'//" -e "s/'$//")"
    export "${key}=${value}"
  done < <(grep -v '^\s*$' "${ENV_FILE}" || true)
  echo "[OK]  Environment variables loaded"
else
  echo "WARNING: .env file not found at ${ENV_FILE}. Continuing with existing environment."
  echo "         Copy .env.example to .env and populate it before first deploy."
fi

# Resolve variables with defaults
AWS_REGION="${AWS_REGION:-us-east-1}"
BEDROCK_MODEL_ID="${BEDROCK_MODEL_ID:-anthropic.claude-3-haiku-20240307-v1:0}"
FRONTEND_URL="${FRONTEND_URL:-http://localhost:3000}"
RENTABILITY_THRESHOLD_SAFE="${RENTABILITY_THRESHOLD_SAFE:-40}"
RENTABILITY_THRESHOLD_CAUTION="${RENTABILITY_THRESHOLD_CAUTION:-20}"
S3_DEPLOY_BUCKET="${S3_DEPLOY_BUCKET:-}"   # required for non-guided deploy; warn below

echo ""
echo "  Environment  : ${ENVIRONMENT}"
echo "  Stack name   : ${STACK_NAME}"
echo "  AWS region   : ${AWS_REGION}"
echo "  Bedrock model: ${BEDROCK_MODEL_ID}"
echo "  Frontend URL : ${FRONTEND_URL}"
echo "  Safe margin  : ${RENTABILITY_THRESHOLD_SAFE}%"
echo "  Caution mgn  : ${RENTABILITY_THRESHOLD_CAUTION}%"

# ---------------------------------------------------------------------------
# 2. Build - npm install
# ---------------------------------------------------------------------------
section "2/6  Building backend"

echo "Installing Node.js dependencies in ${BACKEND_DIR} ..."
npm install --prefix "${BACKEND_DIR}" --prefer-offline

# Run build script only if one exists in package.json
if npm run --prefix "${BACKEND_DIR}" 2>/dev/null | grep -q '^\s*build$'; then
  echo "Running npm run build ..."
  npm run build --prefix "${BACKEND_DIR}"
else
  echo "(No 'build' script in package.json - skipping)"
fi

echo "[OK]  Build complete"

# ---------------------------------------------------------------------------
# 3. Validate SAM template
# ---------------------------------------------------------------------------
section "3/6  Validating SAM template"

sam validate \
  --template "${BACKEND_DIR}/template.yaml" \
  --region "${AWS_REGION}"

echo "[OK]  SAM template is valid"

# ---------------------------------------------------------------------------
# 4. Deploy
# ---------------------------------------------------------------------------
section "4/6  Deploying with SAM"

if [[ "${GUIDED}" == true ]]; then
  # Interactive first-time setup - let SAM prompt for all parameters
  echo "Running guided deploy (interactive) ..."
  sam deploy \
    --guided \
    --template "${BACKEND_DIR}/template.yaml" \
    --stack-name "${STACK_NAME}" \
    --region "${AWS_REGION}" \
    --capabilities CAPABILITY_IAM CAPABILITY_NAMED_IAM
else
  # Non-interactive deploy using parameter overrides from environment
  if [[ -z "${S3_DEPLOY_BUCKET}" ]]; then
    echo "WARNING: S3_DEPLOY_BUCKET is not set." >&2
    echo "         SAM will attempt to use a samconfig.toml or the default managed bucket." >&2
    echo "         Set S3_DEPLOY_BUCKET in .env to specify an explicit artifacts bucket." >&2
  fi

  RESOLVE_S3_FLAG="--resolve-s3"
  if [[ -n "${S3_DEPLOY_BUCKET}" ]]; then
    RESOLVE_S3_FLAG="--s3-bucket ${S3_DEPLOY_BUCKET}"
  fi

  sam deploy \
    --template "${BACKEND_DIR}/template.yaml" \
    --stack-name "${STACK_NAME}" \
    --region "${AWS_REGION}" \
    --capabilities CAPABILITY_IAM CAPABILITY_NAMED_IAM \
    ${RESOLVE_S3_FLAG} \
    --no-confirm-changeset \
    --no-fail-on-empty-changeset \
    --parameter-overrides \
      "Environment=${ENVIRONMENT}" \
      "BedrockModelId=${BEDROCK_MODEL_ID}" \
      "FrontendUrl=${FRONTEND_URL}" \
      "RentabilityThresholdSafe=${RENTABILITY_THRESHOLD_SAFE}" \
      "RentabilityThresholdCaution=${RENTABILITY_THRESHOLD_CAUTION}"
fi

echo "[OK]  SAM deploy complete"

# ---------------------------------------------------------------------------
# 5. Retrieve stack outputs
# ---------------------------------------------------------------------------
section "5/6  Reading stack outputs"

API_ENDPOINT="$(
  aws cloudformation describe-stacks \
    --stack-name "${STACK_NAME}" \
    --region "${AWS_REGION}" \
    --query "Stacks[0].Outputs[?OutputKey=='ApiEndpoint'].OutputValue" \
    --output text
)"

PRODUCTS_TABLE="$(
  aws cloudformation describe-stacks \
    --stack-name "${STACK_NAME}" \
    --region "${AWS_REGION}" \
    --query "Stacks[0].Outputs[?OutputKey=='ProductsTableName'].OutputValue" \
    --output text
)"

echo ""
echo "  API Gateway endpoint : ${API_ENDPOINT}"
echo "  DynamoDB table       : ${PRODUCTS_TABLE}"

# ---------------------------------------------------------------------------
# 6. Write .env.deployed
# ---------------------------------------------------------------------------
section "6/6  Writing deployment record"

cat > "${DEPLOYED_ENV_FILE}" <<EOF
# MarginWise - deployed resource configuration
# Generated by scripts/deploy-backend.sh on $(date -u +"%Y-%m-%dT%H:%M:%SZ")

DEPLOYED_STACK_NAME=${STACK_NAME}
DEPLOYED_ENVIRONMENT=${ENVIRONMENT}
DEPLOYED_AWS_REGION=${AWS_REGION}
DEPLOYED_API_ENDPOINT=${API_ENDPOINT}
DEPLOYED_DYNAMODB_TABLE=${PRODUCTS_TABLE}
DEPLOYED_BEDROCK_MODEL_ID=${BEDROCK_MODEL_ID}
EOF

echo "[OK]  Deployment record written to ${DEPLOYED_ENV_FILE}"

# ---------------------------------------------------------------------------
# 7. Smoke test - verify endpoint connectivity
# ---------------------------------------------------------------------------
section "7  Verifying deployment (connectivity test)"

if [[ -z "${API_ENDPOINT}" ]]; then
  echo "WARNING: Could not determine API endpoint from stack outputs; skipping smoke test." >&2
else
  PRODUCTS_URL="${API_ENDPOINT}/api/products"
  echo "Testing: GET ${PRODUCTS_URL}"

  HTTP_STATUS="$(
    curl --silent --output /dev/null \
         --write-out "%{http_code}" \
         --max-time 15 \
         "${PRODUCTS_URL}" || echo "000"
  )"

  if [[ "${HTTP_STATUS}" == "200" ]]; then
    echo "[OK]  Endpoint responded HTTP ${HTTP_STATUS} - deployment healthy"
  elif [[ "${HTTP_STATUS}" == "000" ]]; then
    echo "WARNING: curl could not reach ${PRODUCTS_URL} (network error or timeout)." >&2
    echo "         The stack was deployed; verify the endpoint manually." >&2
  else
    echo "WARNING: Endpoint returned HTTP ${HTTP_STATUS}." >&2
    echo "         The stack was deployed; check CloudWatch logs if this is unexpected." >&2
  fi
fi

# ---------------------------------------------------------------------------
# Done
# ---------------------------------------------------------------------------
echo ""
echo "============================================================"
echo "  Deployment complete"
echo "  API endpoint : ${API_ENDPOINT:-<see stack outputs>}"
echo "  Stack        : ${STACK_NAME} (${AWS_REGION})"
echo "============================================================"
echo ""
