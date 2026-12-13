# MarginWise Backend

AWS Lambda + API Gateway backend for the MarginWise pricing and promotion simulation engine. All financial calculations are deterministic and independently verifiable.

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Prerequisites](#prerequisites)
3. [Installation](#installation)
4. [Local Development](#local-development)
5. [Running Tests](#running-tests)
6. [Environment Variables](#environment-variables)
7. [Deployment](#deployment)
8. [Lambda Function Reference](#lambda-function-reference)
9. [API Endpoint Reference](#api-endpoint-reference)
10. [DynamoDB Tables](#dynamodb-tables)
11. [IAM Roles](#iam-roles)
12. [Key Formulas](#key-formulas)
13. [Rentability Classification](#rentability-classification)
14. [Troubleshooting](#troubleshooting)

---

## Architecture Overview

```
Browser / Frontend
       │  HTTPS
       ▼
  API Gateway (REST)
       │
       ├── GET  /api/products               ──► ListProductsFunction
       ├── GET  /api/products/{productId}   ──► ListProductsFunction
       ├── POST /api/products               ──► CreateProductFunction
       ├── POST /api/scenarios/discount     ──► CalculateMarginFunction
       ├── POST /api/scenarios/target-margin──► CalculateMarginFunction
       ├── POST /api/scenarios/2x1          ──► SimulatePromotionFunction
       ├── POST /api/scenarios/combo        ──► SimulatePromotionFunction
       ├── POST /api/query/interpret        ──► InterpretScenarioFunction
       └── POST /api/query/explain          ──► ExplainResultFunction
                                                      │
                 ┌────────────────────────────────────┤
                 │ DynamoDB (GetItem/Scan/PutItem)     │ bedrock:InvokeModel
                 ▼                                     ▼
         ┌──────────────┐                    ┌─────────────────────┐
         │   DynamoDB   │                    │   Amazon Bedrock    │
         │  (3 tables)  │                    │  (Claude 3 Haiku)   │
         └──────────────┘                    └─────────────────────┘
```

**Separation of concerns:** Lambda handles all financial calculations deterministically. Bedrock is used only for natural language interpretation (`interpretScenario`) and plain-language explanation (`explainResult`). If Bedrock is unavailable, every other endpoint continues to work.

**Source layout:**

```
backend/
├── src/
│   ├── handlers/              # Lambda entry points (thin wrappers)
│   │   ├── listProductsHandler.js
│   │   ├── createProductHandler.js
│   │   ├── calculateMarginHandler.js
│   │   ├── simulatePromotionHandler.js
│   │   ├── interpretScenarioHandler.js
│   │   └── explainResultHandler.js
│   ├── lib/                   # Business logic (independently testable)
│   │   ├── pricingEngine.js       — base margin calculation
│   │   ├── formulas.js            — discount, 2x1, combo, target-margin
│   │   ├── rentabilityClassifier.js — profitable / reduced / unprofitable
│   │   ├── validation.js          — input validation
│   │   ├── dynamodbClient.js      — DynamoDB operations
│   │   ├── bedrockClient.js       — Bedrock invocation with retry logic
│   │   ├── formatters.js          — Result_Contract builder, number display
│   │   └── errorHandler.js        — structured error responses
│   └── config/
│       ├── constants.js           — shared constants and demo products
│       └── env.js                 — environment variable loading and validation
├── tests/
│   ├── unit/                  # Formula and handler unit tests
│   └── integration/           # DynamoDB and Bedrock integration tests
├── template.yaml              # AWS SAM template (IaC)
└── package.json
```

---

## Prerequisites

| Tool | Version | Purpose |
|------|---------|---------|
| Node.js | 18.x | Lambda runtime and local test execution |
| npm | 8.x+ | Dependency management |
| AWS CLI | 2.x | AWS authentication and resource management |
| AWS SAM CLI | 1.90+ | Local Lambda emulation and deployment |
| Docker | 20.x+ | Required by SAM for local Lambda execution |

Verify before starting:

```bash
node --version            # v18.x
npm --version             # 8.x+
sam --version             # 1.90.x or later
docker ps                 # daemon is running
aws sts get-caller-identity  # credentials are configured
```

---

## Installation

```bash
cd backend
npm install
```

---

## Local Development

### Start the local API

SAM CLI emulates API Gateway and Lambda locally using Docker.

```bash
npm run start:local
# equivalent: sam local start-api
```

The API is available at `http://localhost:3000`.

> **Note:** The first run downloads a Docker image for Node.js 18. This takes a few minutes; subsequent starts are fast.

### Environment variables for local development

Copy the root `.env.example` and fill in your values:

```bash
cp ../.env.example .env
# edit .env with your table names, Bedrock model ID, etc.
```

Start SAM with that env file:

```bash
sam local start-api --env-vars .env
```

Deterministic functions (`listProducts`, `createProduct`, `calculateMargin`, `simulatePromotion`) work without Bedrock credentials. Only `interpretScenario` and `explainResult` require Bedrock access.

### Manual endpoint testing

```bash
# List all products
curl http://localhost:3000/api/products

# Get a single product
curl http://localhost:3000/api/products/cafe_mediano

# Calculate margin with a 20% discount
curl -X POST http://localhost:3000/api/scenarios/discount \
  -H "Content-Type: application/json" \
  -d '{"productId": "cafe_mediano", "discountPercent": 20}'

# Simulate a 2x1 promotion
curl -X POST http://localhost:3000/api/scenarios/2x1 \
  -H "Content-Type: application/json" \
  -d '{"productId": "cafe_mediano"}'

# Simulate a combo promotion
curl -X POST http://localhost:3000/api/scenarios/combo \
  -H "Content-Type: application/json" \
  -d '{
    "products": [
      {"productId": "cafe_mediano", "quantity": 1},
      {"productId": "medialuna", "quantity": 2}
    ],
    "comboDiscountPercent": 10
  }'

# Find the price required to achieve 40% margin
curl -X POST http://localhost:3000/api/scenarios/target-margin \
  -H "Content-Type: application/json" \
  -d '{"productId": "cafe_mediano", "targetMarginPercent": 40}'

# Natural language query (requires real Bedrock credentials)
curl -X POST http://localhost:3000/api/query/interpret \
  -H "Content-Type: application/json" \
  -d '{"query": "what happens if I do a 2x1 on the medium coffee?"}'

# Request a plain-language explanation of a result
curl -X POST http://localhost:3000/api/query/explain \
  -H "Content-Type: application/json" \
  -d '{"result": {"base": {...}, "scenario": {...}, "classification": "profitable_reduced_margin", ...}}'
```

---

## Running Tests

```bash
# Run all tests once
npm test

# Watch mode — reruns on file changes
npm run test:watch

# Generate a coverage report
npm run test:coverage
```

Tests use [Jest](https://jestjs.io/). Unit tests are in `tests/unit/`; integration tests in `tests/integration/`.

All financial formula tests run against known inputs with expected outputs. If a formula test fails, the calculation is broken — do not adjust the test to make it pass.

Integration tests for DynamoDB use `aws-sdk-client-mock` to avoid real AWS calls. Bedrock integration tests also use mocked responses.

---

## Environment Variables

Copy `.env.example` from the project root and fill in values for your deployment.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `AWS_REGION` | Yes | `us-east-1` | AWS region for all services |
| `DYNAMODB_TABLE_NAME` | Yes | `marginwise-products-mvp` | Products table (primary alias) |
| `DYNAMODB_PRODUCTS_TABLE` | Yes | `marginwise-products-mvp` | Products table (used by some handlers directly) |
| `DYNAMODB_SCENARIOS_TABLE` | Yes | `marginwise-scenarios-mvp` | Simulation history table (TTL: 30 days) |
| `DYNAMODB_CONFIG_TABLE` | Yes | `marginwise-config-mvp` | App configuration table |
| `BEDROCK_MODEL_ID` | Yes | `anthropic.claude-3-haiku-20240307-v1:0` | Bedrock model for NLP; must be enabled in AWS console |
| `FRONTEND_URL` | Yes | `http://localhost:3000` | Allowed CORS origin; no trailing slash |
| `RENTABILITY_THRESHOLD_SAFE` | No | `40` | Margin % at or above = "profitable" |
| `RENTABILITY_THRESHOLD_CAUTION` | No | `20` | Margin % at or above but below SAFE = "reduced margin" |
| `RENTABILITY_THRESHOLDS` | No | — | JSON alternative: `{"safe":40,"caution":20}`; individual variables above take precedence |
| `NODE_ENV` | No | `dev` | Runtime environment (`dev`, `staging`, `prod`) |
| `LOG_LEVEL` | No | `info` | CloudWatch log verbosity (`debug`, `info`, `warn`, `error`); avoid `debug` in prod |

> **Never commit a `.env` file** with real values. `.env` is in `.gitignore`. `.env.example` is safe to commit.

The SAM template (`template.yaml`) accepts `BedrockModelId`, `FrontendUrl`, `RentabilityThresholdSafe`, and `RentabilityThresholdCaution` as CloudFormation parameters, so you can override defaults at deploy time without editing any file.

Configuration is loaded at Lambda cold-start by `src/config/env.js`, which validates that all required variables are present and that threshold values are logically consistent (`safe > caution > 0`). Missing required variables or inconsistent thresholds cause the function to fail fast with a clear error message.

---

## Deployment

### First-time setup

**1. Enable Bedrock model access**

In the AWS console, go to **Amazon Bedrock → Model access** and enable the model matching your `BEDROCK_MODEL_ID` (default: `anthropic.claude-3-haiku-20240307-v1:0`). Access requests are usually approved within a few minutes.

**2. Create an S3 bucket for SAM artifacts**

```bash
aws s3 mb s3://<your-sam-bucket> --region us-east-1
```

**3. Build and deploy**

```bash
cd backend
sam build
sam deploy --guided
```

The `--guided` flag prompts for stack name, region, S3 bucket, and parameter overrides. SAM saves answers to `samconfig.toml` for future runs.

**Parameters you will be asked about:**

| Parameter | Description | Example |
|-----------|-------------|---------|
| `Environment` | Deployment stage | `dev` |
| `BedrockModelId` | Bedrock model identifier | `anthropic.claude-3-haiku-20240307-v1:0` |
| `FrontendUrl` | CORS origin | `https://d1234abcd.cloudfront.net` |
| `RentabilityThresholdSafe` | Safe margin % | `40` |
| `RentabilityThresholdCaution` | Caution margin % | `20` |

### Subsequent deployments

```bash
sam build && sam deploy
```

SAM uses `samconfig.toml` and only updates changed resources.

### Useful deployment flags

```bash
# Override parameters without editing samconfig.toml
sam deploy \
  --parameter-overrides \
    "FrontendUrl=https://d1234abcd.cloudfront.net" \
    "Environment=prod"

# Review the changeset before applying
sam deploy --confirm-changeset
```

### After deployment

SAM prints the API Gateway endpoint in the `Outputs` section under `ApiEndpoint`. Copy that URL and set it as `API_BASE_URL` in `frontend/.env`.

To populate DynamoDB with the demo product catalog:

```bash
../scripts/load-test-data.sh
```

---

## Lambda Function Reference

All functions share these properties (from `template.yaml` Globals):

- **Runtime:** Node.js 18.x
- **Timeout:** 30 seconds (60 seconds for Bedrock functions)
- **Memory:** 512 MB

---

### `listProducts` — GET /api/products · GET /api/products/{productId}

Returns the product catalog from DynamoDB. Enriches each product with computed fields (`costBase`, `currentMarginPercent`, `commissionAmountAtCurrentPrice`) calculated by the pricing engine. Accepts an optional `filter` query parameter (`all`, `demo`, `custom`). Also handles single-product lookup via the `{productId}` path.

**IAM role:** `ReadProductsRole` (DynamoDB `GetItem`, `Query`, `Scan` on products table only)

**Deterministic.** No Bedrock involved.

---

### `createProduct` — POST /api/products

Validates the request body against the product schema, generates a kebab-case `productId` from the product name if one is not provided, checks for duplicate IDs, and writes the product to DynamoDB.

**Request body:**

```json
{
  "name": "Café Mediano",
  "price": 2500,
  "costInsumos": 800,
  "costEmpaque": 150,
  "costOperativo": 400,
  "commissionPercent": 0,
  "commissionFixed": 0,
  "currency": "ARS"
}
```

Returns `201 Created` with the saved product, `400` on validation failure, `409` on duplicate `productId`.

**IAM role:** `WriteProductsRole` (DynamoDB `PutItem` on products table only)

**Deterministic.**

---

### `calculateMargin` — POST /api/scenarios/discount · POST /api/scenarios/target-margin

Loads the product from DynamoDB, validates inputs, delegates to `pricingEngine.js` and `formulas.js`, classifies the result, and returns a `Result_Contract`.

**Discount request:**

```json
{ "productId": "cafe_mediano", "discountPercent": 20 }
```

**Target-margin request:**

```json
{ "productId": "cafe_mediano", "targetMarginPercent": 40 }
```

**Response (`Result_Contract`):**

```json
{
  "base":     { "price": 2500, "cost": 1350, "profit": 1150, "marginPercent": 46.0 },
  "scenario": { "price": 2000, "cost": 1350, "profit":  650, "marginPercent": 32.5 },
  "delta":    { "profitPerUnit": -500, "marginPoints": -13.5 },
  "classification": "profitable_reduced_margin",
  "thresholdsUsed": { "safe": 40, "caution": 20 },
  "formulaVersion": "1.0",
  "timestamp": "2024-01-15T12:00:00.000Z"
}
```

**IAM role:** `ReadProductsRole`

**Deterministic.**

---

### `simulatePromotion` — POST /api/scenarios/2x1 · POST /api/scenarios/combo

Applies 2x1 or combo promotion logic and returns per-operation and per-unit metrics.

**2x1 request:**

```json
{ "productId": "cafe_mediano" }
```

**Combo request:**

```json
{
  "products": [
    { "productId": "cafe_mediano", "quantity": 1 },
    { "productId": "medialuna",    "quantity": 2 }
  ],
  "comboDiscountPercent": 10
}
```

The 2x1 response includes `additionalContext.transactionMetrics` with `operationRevenue`, `operationCost`, `operationProfit`, and `operationMarginPercent`. The combo response includes an itemized breakdown of each product's contribution.

**IAM role:** `ReadProductsRole`

**Deterministic.**

---

### `interpretScenario` — POST /api/query/interpret

Sends the user's free-text query to Amazon Bedrock with a structured prompt and returns an extracted intent object. If Bedrock returns a confidence score below 0.80, the response sets `clarificationNeeded: true` and includes `clarificationPrompts` for the frontend to relay to the user.

**Request:**

```json
{ "query": "what if I do a 2x1 on the medium coffee?" }
```

**Response:**

```json
{
  "intent": "simulate_promotion",
  "promotionType": "2x1",
  "productId": "cafe_mediano",
  "confidence": 0.92,
  "clarificationNeeded": false,
  "clarificationPrompts": []
}
```

Returns `503 Service Unavailable` with a form-fallback message if Bedrock fails or times out.

**IAM role:** `BedrockRole` (Bedrock `InvokeModel` + DynamoDB read)

**Non-deterministic.** Requires Bedrock access. The core calculation engine works independently if this endpoint is unavailable.

---

### `explainResult` — POST /api/query/explain

Sends a `Result_Contract` to Amazon Bedrock and returns a plain-language explanation, a recommendation, and a sentiment classification.

**Request:**

```json
{
  "result": { ...Result_Contract... },
  "language": "es"
}
```

**Response:**

```json
{
  "explanation": "Applying a 20% discount reduces your profit per unit from $1,150 to $650...",
  "recommendation": "This scenario reduces margin significantly. Consider a smaller discount.",
  "sentiment": "neutral"
}
```

Explanation text is capped at 1000 characters. Returns `503` if Bedrock fails; the frontend displays numeric results without explanation in that case.

**IAM role:** `BedrockRole`

**Non-deterministic.** Explanations are advisory only — all financial figures come from the deterministic engine.

---

## API Endpoint Reference

| Method | Path | Handler | Auth | Description |
|--------|------|---------|------|-------------|
| GET | `/api/products` | `listProducts` | None | List all products with computed margins |
| GET | `/api/products/{productId}` | `listProducts` | None | Get a single product by ID |
| POST | `/api/products` | `createProduct` | None | Add a new product to the catalog |
| POST | `/api/scenarios/discount` | `calculateMargin` | None | Simulate a percentage discount |
| POST | `/api/scenarios/target-margin` | `calculateMargin` | None | Find the price needed for a target margin |
| POST | `/api/scenarios/2x1` | `simulatePromotion` | None | Simulate a buy-two-pay-one promotion |
| POST | `/api/scenarios/combo` | `simulatePromotion` | None | Simulate a combo bundle promotion |
| POST | `/api/query/interpret` | `interpretScenario` | Bedrock | Parse a free-text query into scenario parameters |
| POST | `/api/query/explain` | `explainResult` | Bedrock | Generate a plain-language explanation of results |

All endpoints return `Content-Type: application/json`. CORS is enabled for the origin in `FRONTEND_URL`.

**Common error codes:**

| HTTP Status | Error Code | Meaning |
|-------------|-----------|---------|
| 400 | `INVALID_INPUT` | Request body failed validation |
| 400 | `INVALID_DISCOUNT` | discountPercent outside 0–100 |
| 400 | `INVALID_TARGET_MARGIN` | targetMarginPercent outside 0–100 |
| 400 | `INVALID_PRICE` | Price is zero, negative, or non-integer |
| 404 | `PRODUCT_NOT_FOUND` | productId does not exist in catalog |
| 409 | `PRODUCT_ALREADY_EXISTS` | Duplicate productId on create |
| 503 | `BEDROCK_UNAVAILABLE` | Bedrock timed out or returned an error |
| 503 | `DATABASE_UNAVAILABLE` | DynamoDB temporarily unreachable |
| 500 | `INTERNAL_ERROR` | Unexpected server error |

---

## DynamoDB Tables

All tables use **on-demand billing** (PAY_PER_REQUEST) — no capacity planning required for the MVP. Tables are created by `sam deploy`.

### `marginwise-products-mvp` — Product Catalog

| Attribute | Type | Key | Description |
|-----------|------|-----|-------------|
| `productId` | String | Partition key | Unique identifier (kebab-case, e.g. `cafe_mediano`) |
| `name` | String | — | Human-readable product name |
| `price` | Number | — | Selling price in minor currency units (integer ≥ 0) |
| `costInsumos` | Number | — | Ingredient / acquisition cost |
| `costEmpaque` | Number | — | Packaging cost |
| `costOperativo` | Number | — | Allocated operational cost per unit |
| `commissionPercent` | Number | — | Percentage commission (0.0–100.0) |
| `commissionFixed` | Number | — | Fixed commission per unit |
| `currency` | String | — | ISO 4217 currency code (e.g. `ARS`) |

### `marginwise-scenarios-mvp` — Simulation History

| Attribute | Type | Key | Description |
|-----------|------|-----|-------------|
| `scenarioId` | String | Partition key | UUID |
| `productId` | String | — | Referenced product |
| `scenarioType` | String | — | `discount`, `2x1`, `combo`, `target_margin` |
| `parameters` | Map | — | Input parameters for the scenario |
| `result` | Map | — | Full `Result_Contract` |
| `timestamp` | String | — | ISO 8601 creation time |
| `expiresAt` | Number | TTL | Unix epoch seconds; records expire after 30 days |

### `marginwise-config-mvp` — Application Configuration

| Attribute | Type | Key | Description |
|-----------|------|-----|-------------|
| `configKey` | String | Partition key | Configuration key (e.g. `rentabilityThresholds`) |
| `value` | Map/String | — | Configuration value |

---

## IAM Roles

Three roles are created by the SAM template, following least-privilege:

| Role | Used by | Permissions |
|------|---------|-------------|
| `ReadProductsRole` | `listProducts`, `calculateMargin`, `simulatePromotion` | DynamoDB `GetItem`, `Query`, `Scan` on products table; CloudWatch Logs write to own log group |
| `WriteProductsRole` | `createProduct` | DynamoDB `PutItem` on products table; CloudWatch Logs write to own log group |
| `BedrockRole` | `interpretScenario`, `explainResult` | Bedrock `InvokeModel` on specific model ARN; DynamoDB `GetItem`, `Query`, `Scan` on products table; CloudWatch Logs write to own log group |

No role has wildcard (`*`) resource or action permissions.

---

## Key Formulas

All calculations use [decimal.js](https://mikemcl.github.io/decimal.js/) to avoid floating-point rounding errors. Rounding to two decimal places happens only at display time; full precision is preserved for all intermediate calculations.

```
cost_base       = costInsumos + costEmpaque + costOperativo
commission      = price × commissionPercent / 100 + commissionFixed
cost_total      = cost_base + commission
profit          = price − cost_total
margin_percent  = (profit / price) × 100
```

**Discount simulation:**

```
scenario_price  = base_price × (1 − discountPercent / 100)
scenario_profit = scenario_price − cost_total
scenario_margin = (scenario_profit / scenario_price) × 100
```

**2x1 promotion:**

```
operation_revenue      = price × 1       (customer pays for one unit)
operation_cost         = cost_total × 2  (business delivers two units)
operation_profit       = operation_revenue − operation_cost
operation_margin       = (operation_profit / operation_revenue) × 100
average_profit_per_unit = operation_profit / 2
```

**Target price (inverse margin):**

```
required_price = cost_total / (1 − targetMarginPercent / 100)
```

**Combo:**

```
combo_revenue = SUM(product_price × quantity) × (1 − comboDiscountPercent / 100)
combo_cost    = SUM(product_cost_total × quantity)
combo_profit  = combo_revenue − combo_cost
combo_margin  = (combo_profit / combo_revenue) × 100
```

Formula version `1.0` is included in every `Result_Contract` for traceability. When a formula changes, the `formulaVersion` field is incremented and documented.

---

## Rentability Classification

Thresholds are loaded from environment variables at Lambda cold-start. Defaults are `SAFE=40` and `CAUTION=20`. The AI model (Bedrock) **never decides** threshold values.

| Classification | Condition | Recommendation |
|----------------|-----------|----------------|
| `profitable` | margin ≥ `THRESHOLD_SAFE` (default 40%) | ✓ Proceed |
| `profitable_reduced_margin` | `THRESHOLD_CAUTION` ≤ margin < `THRESHOLD_SAFE` | ⚠ Review carefully |
| `unprofitable` | margin < `THRESHOLD_CAUTION` (default 20%) | ✗ Not recommended |

Boundary values are classified into the **higher** category: a margin of exactly 40% is `profitable`, not `profitable_reduced_margin`.

---

## Troubleshooting

### `sam local start-api` fails with "Docker not found"

SAM requires Docker to emulate Lambda. Install [Docker Desktop](https://docs.docker.com/get-docker/) and ensure the daemon is running:

```bash
docker ps   # should return a table, not an error
```

### `AccessDeniedException` when calling Bedrock locally

`interpretScenario` and `explainResult` call a real Bedrock endpoint even in local mode. Check:

1. Your AWS credentials (`aws configure`) have `bedrock:InvokeModel` permission.
2. The model in `BEDROCK_MODEL_ID` is enabled under **Amazon Bedrock → Model access** in the AWS console.
3. You are pointing to a region where Bedrock is available (`us-east-1`, `us-west-2`, `eu-west-1`).

All deterministic functions (`listProducts`, `createProduct`, `calculateMargin`, `simulatePromotion`) work without Bedrock access.

### `ResourceNotFoundException` from DynamoDB

The table does not exist. Run `sam deploy` to create it, or verify the `DYNAMODB_TABLE_NAME` variable matches the table name in your AWS account:

```bash
aws dynamodb describe-table --table-name marginwise-products-mvp
```

### Tests fail with "Cannot find module"

Run `npm install` from the `backend/` directory. If you are on Node.js < 18, upgrade — the Lambda runtime is Node.js 18.x.

```bash
node --version   # must be v18.x
npm install
npm test
```

### Formula result differs from expected value

All calculations use `decimal.js`. If you are manually verifying a result, apply the exact same formula:

```
profit = price − (costInsumos + costEmpaque + costOperativo + commissionFixed + price × commissionPercent / 100)
```

Do not use floating-point arithmetic for comparison — rounding differences will cause false mismatches.

### CORS errors from the frontend

`FRONTEND_URL` must exactly match the browser's origin, including scheme and port. No trailing slash.

- Local development: `http://localhost:3000`
- Production: `https://d1234abcd.cloudfront.net`

If you change the frontend URL after deployment, re-deploy with the updated parameter:

```bash
sam deploy --parameter-overrides "FrontendUrl=https://your-new-url.example.com"
```

### CloudWatch logs show no output

The Lambda execution role needs `logs:CreateLogStream` and `logs:PutLogEvents` for its log group. The SAM template creates these permissions automatically. If you created a function manually, attach the `AWSLambdaBasicExecutionRole` managed policy.

Verify the log group exists:

```bash
aws logs describe-log-groups --log-group-name-prefix /aws/lambda/marginwise
```

### Configuration validation error at startup

`src/config/env.js` validates all variables at cold-start. Common causes:

- `RENTABILITY_THRESHOLD_SAFE` ≤ `RENTABILITY_THRESHOLD_CAUTION` — safe must be strictly greater than caution.
- `RENTABILITY_THRESHOLD_CAUTION` ≤ 0 — caution must be a positive number.
- `AWS_REGION` is not a recognized AWS region string.
- A required table name variable is empty or unset.

Check CloudWatch logs for the exact validation error message.

### `sam deploy` fails with "S3 bucket does not exist"

Create the S3 bucket for SAM artifacts before deploying:

```bash
aws s3 mb s3://<your-sam-bucket> --region us-east-1
sam deploy --s3-bucket <your-sam-bucket>
```

---

## Further Reading

- [Product vision and scope](/docs/01-vision-y-alcance.md)
- [Functional requirements](/docs/02-requisitos-funcionales.md)
- [Technical architecture](/docs/03-arquitectura-tecnica.md)
- [Security and responsible use](/docs/04-seguridad-y-uso-responsable.md)
- [Frontend setup](/frontend/README.md)
- [Project root README](/README.md)

---

## Despliegue en AWS

### 1. Selección de región

Elegí una región que soporte Amazon Bedrock con acceso al modelo Claude. Al momento del MVP se recomienda `us-east-1` o `us-west-2`.

```bash
export AWS_REGION=us-east-1
```

### 2. Habilitar acceso al modelo Bedrock

Desde la consola de AWS:
1. Ir a **Amazon Bedrock → Model access**.
2. Solicitar acceso a **Anthropic Claude 3 Haiku** (u otro modelo configurado en `BEDROCK_MODEL_ID`).
3. Esperar aprobación (puede ser inmediata o tomar unos minutos).

Sin este paso, el handler `interpretScenarioHandler` y `explainResultHandler` retornan 503.

### 3. Cargar el catálogo demo en DynamoDB

Después del primer `sam deploy`:

```bash
bash scripts/load-test-data.sh
```

El script carga los 3 productos de cafetería (`cafe_mediano`, `medialuna`, `cortado`) y los umbrales de rentabilidad en sus respectivas tablas.

### 4. Configurar CORS con `FRONTEND_URL`

En `backend/template.yaml`, el parámetro `FrontendUrl` define el origen permitido para CORS.
Al desplegar, pasalo como parámetro o editá el valor `Default`:

```bash
sam deploy --parameter-overrides FrontendUrl=https://tu-dominio.com
```

### 5. Verificar el preflight CORS

```bash
curl -X OPTIONS https://<api-id>.execute-api.<region>.amazonaws.com/api/products \
  -H "Origin: https://tu-dominio.com" \
  -H "Access-Control-Request-Method: GET" \
  -v
```

La respuesta debe incluir:
```
Access-Control-Allow-Origin: https://tu-dominio.com
Access-Control-Allow-Methods: GET,POST,OPTIONS
```
