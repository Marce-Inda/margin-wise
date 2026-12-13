# MarginWise Backend

AWS Lambda + API Gateway backend for the MarginWise pricing and promotion simulation engine. All financial calculations are deterministic and independently verifiable.

---

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Installation](#installation)
3. [Local Development](#local-development)
4. [Running Tests](#running-tests)
5. [Environment Variables](#environment-variables)
6. [Deployment](#deployment)
7. [Architecture Overview](#architecture-overview)
8. [Lambda Function Reference](#lambda-function-reference)
9. [Key Formulas](#key-formulas)
10. [Rentability Classification](#rentability-classification)
11. [Troubleshooting](#troubleshooting)

---

## Prerequisites

| Tool | Version | Purpose |
|------|---------|---------|
| Node.js | 18.x | Lambda runtime |
| npm | 8.x+ | Dependency management |
| AWS CLI | 2.x | AWS authentication and resource management |
| AWS SAM CLI | 1.90+ | Local Lambda emulation and deployment |
| Docker | 20.x+ | Required by SAM for local execution |

Verify your tools:

```bash
node --version    # should be v18.x
sam --version     # should be 1.90.x or later
aws sts get-caller-identity   # confirms AWS credentials are configured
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

The API is available at `http://localhost:3000`. All six endpoints respond the same way they do in AWS.

> **Note**: First run downloads a Docker image for Node.js 18. This takes a few minutes; subsequent starts are fast.

### Test an endpoint manually

```bash
# List all products
curl http://localhost:3000/api/products

# Calculate margin with a 20% discount
curl -X POST http://localhost:3000/api/scenarios/discount \
  -H "Content-Type: application/json" \
  -d '{"productId": "cafe_mediano", "discountPercent": 20}'

# Natural language query (requires real AWS credentials + Bedrock access)
curl -X POST http://localhost:3000/api/query/interpret \
  -H "Content-Type: application/json" \
  -d '{"query": "what happens if I do a 20% discount on the medium coffee?"}'
```

### Environment variables for local development

SAM reads environment variables from the shell or from a local env file. Copy the root template and fill in your values:

```bash
cp ../.env.example .env
# edit .env with your DynamoDB table name, Bedrock model ID, etc.
```

Then start SAM with that env file:

```bash
sam local start-api --env-vars .env
```

Deterministic functions (`listProducts`, `calculateMargin`, `simulatePromotion`, `createProduct`) work without Bedrock credentials. Only `interpretScenario` and `explainResult` require Bedrock access.

---

## Running Tests

```bash
# Run all tests once
npm test

# Run in watch mode (re-runs on file changes)
npm run test:watch

# Generate a coverage report
npm run test:coverage
```

Tests use [Jest](https://jestjs.io/). Unit tests live in `tests/unit/`; integration tests in `tests/integration/`.

All financial formula tests run against known inputs with expected outputs. If a formula test fails, the calculation is broken — do not adjust the test to make it pass.

---

## Environment Variables

Copy `.env.example` from the project root and set the following variables.

| Variable | Default | Description |
|----------|---------|-------------|
| `AWS_REGION` | `us-east-1` | AWS region for all services |
| `DYNAMODB_TABLE_NAME` | `marginwise-products-mvp` | Products table (alias) |
| `DYNAMODB_PRODUCTS_TABLE` | `marginwise-products-mvp` | Products table |
| `DYNAMODB_SCENARIOS_TABLE` | `marginwise-scenarios-mvp` | Simulation history (TTL: 30 days) |
| `DYNAMODB_CONFIG_TABLE` | `marginwise-config-mvp` | App configuration |
| `BEDROCK_MODEL_ID` | `anthropic.claude-3-haiku-20240307-v1:0` | Bedrock model for NLP |
| `FRONTEND_URL` | `http://localhost:3000` | Allowed CORS origin |
| `RENTABILITY_THRESHOLD_SAFE` | `40` | Margin % at or above = profitable |
| `RENTABILITY_THRESHOLD_CAUTION` | `20` | Margin % at or above = reduced margin |
| `NODE_ENV` | `dev` | Runtime environment (`dev`, `staging`, `prod`) |
| `LOG_LEVEL` | `info` | CloudWatch log verbosity (`debug`, `info`, `warn`, `error`) |

> **Never commit a `.env` file** with real values. The `.env.example` file is safe to commit.

The SAM template (`template.yaml`) accepts `BedrockModelId`, `FrontendUrl`, `RentabilityThresholdSafe`, and `RentabilityThresholdCaution` as CloudFormation parameters, so you can override defaults at deploy time without editing the template.

---

## Deployment

### First-time setup

1. **Request Bedrock model access** in the AWS console under Amazon Bedrock → Model access. Enable the model matching your `BEDROCK_MODEL_ID` (default: Claude 3 Haiku).

2. **Create an S3 bucket** for SAM artifacts (replace `<your-bucket>`):

   ```bash
   aws s3 mb s3://<your-bucket> --region us-east-1
   ```

3. **Build and deploy**:

   ```bash
   cd backend
   sam build
   sam deploy --guided
   ```

   The `--guided` flag walks you through stack name, region, S3 bucket, and parameter overrides. SAM saves your choices to `samconfig.toml` for subsequent deployments.

### Subsequent deployments

```bash
sam build && sam deploy
```

SAM uses the saved `samconfig.toml` and only updates changed resources.

### Useful deployment flags

```bash
# Override parameters without editing samconfig.toml
sam deploy \
  --parameter-overrides \
    "FrontendUrl=https://d1234abcd.cloudfront.net" \
    "Environment=prod"

# Confirm changeset before applying
sam deploy --confirm-changeset
```

### After deployment

SAM prints the API Gateway endpoint URL in the `Outputs` section. Copy `ApiEndpoint` and set it as `API_BASE_URL` in `frontend/.env`.

To load sample products into DynamoDB, run the load script from the project root:

```bash
../scripts/load-test-data.sh
```

---

## Architecture Overview

```
Browser / Frontend
       │  HTTPS
       ▼
  API Gateway  ──────────────────────────────────────────────────────
       │                                                              │
  ┌────┴─────┐  ┌──────────────┐  ┌──────────────┐  ┌────────────┐  │
  │  list    │  │   create     │  │  calculate   │  │  simulate  │  │
  │ Products │  │   Product    │  │   Margin     │  │ Promotion  │  │
  └────┬─────┘  └──────┬───────┘  └──────┬───────┘  └─────┬──────┘  │
       │               │                  │                 │         │
       └───────────────┴──────────────────┴─────────────────┘         │
                              │ DynamoDB read/write                    │
                         ┌────▼────────────┐                          │
                         │    DynamoDB     │                          │
                         │  (3 tables)     │                          │
                         └─────────────────┘                          │
                                                                       │
       ┌────────────────────────────────────────────────────────────── ┘
       │
  ┌────┴──────────┐  ┌──────────────┐
  │  interpret   │  │   explain    │
  │  Scenario    │  │   Result     │
  └────┬──────────┘  └──────┬───────┘
       │                    │
       └────────────────────┘
              │ bedrock:InvokeModel
         ┌────▼────────────┐
         │  Amazon Bedrock │
         │  (Claude 3 Haiku)│
         └─────────────────┘
```

**IAM roles follow least-privilege** — three distinct roles are created:

| Role | Functions | Permissions |
|------|-----------|-------------|
| `ReadProductsRole` | `listProducts`, `calculateMargin`, `simulatePromotion` | DynamoDB `GetItem`, `Query`, `Scan` on products table |
| `WriteProductsRole` | `createProduct` | DynamoDB `PutItem` on products table |
| `BedrockRole` | `interpretScenario`, `explainResult` | `bedrock:InvokeModel` + DynamoDB read |

CloudWatch log groups are pre-created with 30-day retention, one per function.

### Source layout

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
│   │   ├── bedrockClient.js       — Bedrock invocation
│   │   ├── formatters.js          — Result_Contract builder, number display
│   │   └── errorHandler.js        — structured error responses
│   └── config/
│       ├── constants.js           — shared constants
│       └── env.js                 — environment variable loading and validation
├── tests/
│   ├── unit/                  # Formula and handler unit tests
│   └── integration/           # DynamoDB and Bedrock integration tests
├── template.yaml              # AWS SAM template (IaC)
└── package.json
```

---

## Lambda Function Reference

### `listProducts` — GET /api/products

Returns the full product catalog from DynamoDB.

Also handles `GET /api/products/{productId}` to fetch a single product.

**Deterministic.** No Bedrock involved.

---

### `createProduct` — POST /api/products

Adds a new product to the catalog.

**Request body:**

```json
{
  "productId": "cafe_mediano",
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

**Deterministic.** Validates all fields before writing.

---

### `calculateMargin` — POST /api/scenarios/discount and POST /api/scenarios/target-margin

Computes the financial impact of a discount or the price required to hit a target margin.

**Discount request:**

```json
{ "productId": "cafe_mediano", "discountPercent": 20 }
```

**Target-margin request:**

```json
{ "productId": "cafe_mediano", "targetMarginPercent": 40 }
```

**Response (Result_Contract):**

```json
{
  "base": { "price": 2500, "cost": 1350, "profit": 1150, "marginPercent": 46.0 },
  "scenario": { "price": 2000, "cost": 1350, "profit": 650, "marginPercent": 32.5 },
  "delta": { "profitPerUnit": -500, "marginPoints": -13.5 },
  "classification": "profitable_reduced_margin",
  "thresholdsUsed": { "safe": 40, "caution": 20 },
  "formulaVersion": "1.0"
}
```

**Deterministic.**

---

### `simulatePromotion` — POST /api/scenarios/2x1 and POST /api/scenarios/combo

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

**Deterministic.**

---

### `interpretScenario` — POST /api/query/interpret

Sends a natural language query to Amazon Bedrock and returns a structured intent object.

**Request:**

```json
{ "query": "what if I do a 2x1 on the medium coffee?" }
```

**Response:**

```json
{
  "intent": "simulate_2x1",
  "productId": "cafe_mediano",
  "confidence": 0.92
}
```

**Non-deterministic.** Requires Bedrock access. The app degrades gracefully if this endpoint is unavailable — users can configure scenarios manually through the forms.

---

### `explainResult` — POST /api/query/explain

Sends a Result_Contract to Amazon Bedrock and returns a plain-language explanation.

**Request:**

```json
{
  "result": { ...Result_Contract... },
  "language": "es"
}
```

**Non-deterministic.** Requires Bedrock access. Explanations are advisory only — all financial figures come from the deterministic engine.

---

## Key Formulas

All calculations use [decimal.js](https://mikemcl.github.io/decimal.js/) to avoid floating-point rounding errors. Rounding to two decimal places happens only at display time.

```
cost_base       = costInsumos + costEmpaque + costOperativo
commission      = price × commissionPercent / 100 + commissionFixed
cost_total      = cost_base + commission
profit          = price − cost_total
margin_percent  = (profit / price) × 100
```

**2x1 promotion:**

```
operation_revenue      = price × 1       (customer pays for one unit)
operation_cost         = cost_base × 2   (business delivers two units)
operation_profit       = operation_revenue − operation_cost
operation_margin       = (operation_profit / operation_revenue) × 100
average_profit_per_unit = operation_profit / 2
```

**Target price (inverse margin):**

```
required_price = cost_total / (1 − targetMarginPercent / 100)
```

Formula version `1.0` is included in every Result_Contract for traceability.

---

## Rentability Classification

Thresholds are configurable via environment variables. The defaults below match the values in `.env.example`.

| Classification | Condition | Recommendation |
|---|---|---|
| `profitable` | margin ≥ 40% | ✓ Proceed |
| `profitable_reduced_margin` | 20% ≤ margin < 40% | ⚠ Review |
| `unprofitable` | margin < 20% | ✗ Not recommended |

The AI model (Bedrock) **never decides** which threshold values to use. Thresholds come exclusively from environment variables (`RENTABILITY_THRESHOLD_SAFE`, `RENTABILITY_THRESHOLD_CAUTION`).

---

## Troubleshooting

### `sam local start-api` fails with "Docker not found"

SAM requires Docker to emulate Lambda. Install [Docker Desktop](https://docs.docker.com/get-docker/) and ensure the daemon is running (`docker ps` should return without error).

### `AccessDeniedException` when calling Bedrock locally

The `interpretScenario` and `explainResult` functions call a real AWS Bedrock endpoint even in local mode. Make sure:

1. Your AWS credentials (`aws configure`) have `bedrock:InvokeModel` permission.
2. The model specified in `BEDROCK_MODEL_ID` has been enabled in the Bedrock console under **Model access**.
3. You are deploying to a region where Bedrock is available (e.g., `us-east-1`, `us-west-2`).

Deterministic functions (`listProducts`, `calculateMargin`, `simulatePromotion`, `createProduct`) do not need Bedrock and will work with DynamoDB credentials alone.

### `ResourceNotFoundException` from DynamoDB

The table does not exist in your AWS account. Run `sam deploy` to create it, or create it manually with the same name shown in `DYNAMODB_TABLE_NAME`.

### Tests fail with "Cannot find module"

Run `npm install` from the `backend/` directory. If you are on Node.js < 18, upgrade — the Lambda runtime is Node.js 18.x.

### Formula result differs from expected value

All financial calculations use `decimal.js`. If you are comparing against a manual calculation, make sure you are applying the same formula:

```
profit = price − (costInsumos + costEmpaque + costOperativo + commission)
```

Do not use floating-point arithmetic for verification — rounding errors will cause false mismatches.

### CORS errors from the frontend

`FRONTEND_URL` in your environment must exactly match the origin the browser sends. For local development this is `http://localhost:3000`. In production it must be your CloudFront or Amplify domain (e.g., `https://d1234abcd.cloudfront.net`). No trailing slash.

### CloudWatch logs show no output

Check that the Lambda execution role includes `logs:CreateLogStream` and `logs:PutLogEvents` for its log group. The SAM template creates these permissions automatically; if you created the function manually, attach the `AWSLambdaBasicExecutionRole` managed policy.

---

## Further Reading

- [Product vision and scope](/docs/01-vision-y-alcance.md)
- [Functional requirements](/docs/02-requisitos-funcionales.md)
- [Technical architecture](/docs/03-arquitectura-tecnica.md)
- [Security and responsible use](/docs/04-seguridad-y-uso-responsable.md)
- [Frontend setup](/frontend/README.md)
