# MarginWise

A price and promotion simulator for small businesses. MarginWise lets users test discounts and promotions and immediately see whether an offer still makes money, with clear numbers, not guesses. The current demo uses a sample coffee shop catalog with three products and their costs.

**Core principle:** the app calculates exact financial results; AI is designed to explain and help interpret them. Amazon Bedrock (Claude) is intended to handle only natural language and plain-language explanations. This integration is not yet verified due to a quota limit, and the live demo runs without AI. Every margin calculation is deterministic, transparent, and verifiable.

**Repositorio:** [https://github.com/Marce-Inda/margin-wise](https://github.com/Marce-Inda/margin-wise)

---

## Estado del proyecto

**🟢 Demo en vivo:** [https://margin-wise-web.amplify.app/](https://margin-wise-web.amplify.app/)

La web está publicada en AWS Amplify por subida manual de ZIP. Todas las simulaciones se ejecutan en el navegador; no hay conexión al backend ni a ningún servicio de IA. Incluye un asistente guiado basado en reglas (sin IA) para descuento porcentual y 2×1.

| Modo | Estado | Qué funciona |
|------|--------|-------------|
| **Modo Manual (navegador)** | 🟢 Operativo (Amplify) | Descuento, 2×1, combo, margen objetivo, asistente guiado |
| **Modo AWS** | 🔵 Backend desplegado; IA no verificada | Catálogo en DynamoDB activo (3 productos); Bedrock falla por límite de cuota |

Para el guion de demo con valores exactos verificables, ver [DEMO.md](DEMO.md).
Para la narrativa del hackatón y la tabla de capacidades, ver [HACKATHON.md](HACKATHON.md).

### Verificación rápida

1. Abrí [https://margin-wise-web.amplify.app/](https://margin-wise-web.amplify.app/) en cualquier navegador.
2. Seleccioná **Café Mediano** en la lista de productos.
3. Elegí **Promoción 2×1** e ingresá cantidad **30**.
4. Hacé clic en **Calcular escenario**.
5. Verificá: 15 promociones · ARS 37.500 ingresos totales · ARS 40.500 costos totales · **−ARS 3.000 pérdida total** · clasificación **No rentable**.

**Verificación de descuento:**

1. Mismo producto, elegí **Descuento porcentual**, ingresá **20 %**, cantidad **30**.
2. Hacé clic en **Calcular escenario**.
3. Verificá: precio pasa de ARS 2.500 a ARS 2.000 · columna Diferencia muestra **−ARS 500** · totales de 30 unidades: **ARS 60.000 ingresos · ARS 40.500 costos · ARS 19.500 ganancia**.

---

## Table of Contents

1. [MVP Scope](#mvp-scope)
2. [Technology Stack](#technology-stack)
3. [Prerequisites](#prerequisites)
4. [Quick Start](#quick-start)
5. [Project Structure](#project-structure)
6. [Environment Variables](#environment-variables)
7. [Local Development](#local-development)
8. [Running Tests](#running-tests)
9. [Deployment](#deployment)
10. [Documentation](#documentation)
11. [Key Formulas](#key-formulas)
12. [Rentability Classification](#rentability-classification)

---

## MVP Scope

| Feature | Included |
|---------|----------|
| Product catalog with pricing and costs | ✓ |
| Deterministic margin calculation | ✓ |
| Discount simulations (percentage, 2×1, combo) | ✓ |
| Target-margin calculator (what price do I need?) | ✓ |
| Natural language scenario queries via Bedrock | ✓ |
| Plain-language result explanations via Bedrock | ✓ |
| Synthetic coffee shop demo (3 example products) | ✓ |
| Rentability classification (profitable / caution / unprofitable) | ✓ |
| WCAG 2.1 AA accessible interface | ✓ |
| Bank/payment connections, invoice generation, tax declarations | ✗ |
| CSV import, sales history, inventory | ✗ |

---

## Technology Stack

| Layer | Technology |
|-------|-----------|
| Backend compute | AWS Lambda (Node.js 22) |
| API | Amazon API Gateway (REST) |
| Database | Amazon DynamoDB |
| AI / NLP | Amazon Bedrock (Claude Haiku 4.5 — `eu.anthropic.claude-haiku-4-5-20251001-v1:0`) |
| Frontend hosting | AWS Amplify Hosting (subida manual de ZIP) |
| Infrastructure as Code | AWS SAM (`backend/template.yaml`) |
| Monitoring | Amazon CloudWatch |

**Lambda functions:**

| Function | Purpose | Deterministic |
|----------|---------|:---:|
| `listProducts` | Fetch product catalog | ✓ |
| `calculateMargin` | Compute cost, profit, margin | ✓ |
| `simulatePromotion` | Apply discount or promotion logic | ✓ |
| `interpretScenario` | Parse natural language via Bedrock | — |
| `explainResult` | Generate plain-language explanation via Bedrock | — |

---

## Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| Node.js | ≥ 22 | Lambda runtime; also used for local tests |
| npm | ≥ 9 | Installed with Node.js |
| AWS CLI | ≥ 2 | Authentication and resource management |
| AWS SAM CLI | ≥ 1.90 | Local Lambda emulation and deployment |
| Docker | ≥ 20 | Required by SAM for local execution |
| AWS account | — | Bedrock model access must be enabled in the console |

Verify your setup:

```bash
node --version            # v18.x or later
sam --version             # 1.90.x or later
aws sts get-caller-identity   # confirms credentials are configured
docker ps                 # Docker daemon is running
```

---

## Quick Start

```bash
# 1. Clone the repository
git clone https://github.com/Marce-Inda/margin-wise.git
cd margin-wise

# 2. Install backend dependencies
cd backend && npm install && cd ..

# 3. Install frontend dependencies
cd frontend && npm install && cd ..

# 4. Configure environment variables
cp .env.example .env
# Edit .env — set AWS_REGION, DYNAMODB_TABLE_NAME, BEDROCK_MODEL_ID at minimum

# 5. Start the backend locally (requires Docker)
cd backend
sam local start-api --port 3000

# 6. In a second terminal, serve the frontend
cd frontend
npm run dev          # serves frontend/src on http://localhost:8000

# Open http://localhost:8000 in your browser
```

---

## Project Structure

```
margin-wise/
├── docs/                          # Product and architecture documentation
│   ├── 01-vision-y-alcance.md
│   ├── 02-requisitos-funcionales.md
│   ├── 03-arquitectura-tecnica.md
│   ├── 04-seguridad-y-uso-responsable.md
│   └── 05-demo-y-plan-de-implementacion.md
│
├── backend/                       # AWS Lambda functions and core logic
│   ├── src/
│   │   ├── handlers/              # Lambda entry points (thin wrappers)
│   │   ├── lib/                   # Business logic (pricingEngine, formulas, validation…)
│   │   └── config/                # Constants and environment variable loading
│   ├── tests/
│   │   ├── unit/                  # Formula and handler unit tests
│   │   └── integration/           # DynamoDB and Bedrock integration tests
│   ├── template.yaml              # AWS SAM template (IaC)
│   ├── package.json
│   └── README.md                  # Backend setup and deployment guide
│
├── frontend/                      # Static web application
│   ├── src/
│   │   ├── index.html             # Single-page application shell
│   │   ├── css/                   # Design tokens, accessibility styles, layout
│   │   ├── js/                    # API client, UI controller, formatters, guided assistant, app entry
│   │   └── data/
│   │       └── products.json      # Fallback product catalog (used offline)
│   ├── tests/
│   ├── package.json
│   └── README.md                  # Frontend setup and deployment guide
│
├── scripts/                       # Deployment and utility scripts
│   ├── deploy-backend.sh          # SAM build + deploy
│   ├── deploy-frontend.sh         # Build + sync to S3/CloudFront
│   ├── load-test-data.sh          # Load synthetic demo products into DynamoDB
│   └── local-dev.sh               # Local development setup
│
├── .kiro/                         # Kiro configuration (specs, steering, hooks, skills)
├── .env.example                   # Environment variable template (safe to commit)
└── README.md                      # This file
```

---

## Environment Variables

Copy the root template and fill in the values:

```bash
cp .env.example .env
```

| Variable | Default | Description |
|----------|---------|-------------|
| `AWS_REGION` | `us-east-1` | Region for all AWS resources (backend deployed in `eu-north-1`) |
| `DYNAMODB_TABLE_NAME` | `marginwise-products-mvp` | Products table name |
| `BEDROCK_MODEL_ID` | `eu.anthropic.claude-haiku-4-5-20251001-v1:0` | Model for NLP and explanations |
| `FRONTEND_URL` | `http://localhost:3000` | CORS-allowed frontend origin |
| `RENTABILITY_THRESHOLD_SAFE` | `40` | Margin % at or above = `profitable` |
| `RENTABILITY_THRESHOLD_CAUTION` | `20` | Margin % at or above = `profitable_reduced_margin` |
| `API_BASE_URL` | `http://localhost:3000` | API Gateway base URL (auto-populated by deploy script) |
| `NODE_ENV` | `dev` | Runtime environment (`dev`, `staging`, `prod`) |
| `LOG_LEVEL` | `info` | CloudWatch log verbosity |

The frontend has its own `frontend/.env.example` with `VITE_`-prefixed variables. See [frontend/README.md](frontend/README.md) for details.

> **Never commit a `.env` file** with real values. It is excluded by `.gitignore`.

---

## Local Development

### Backend

SAM CLI emulates API Gateway and Lambda locally using Docker:

```bash
cd backend
sam local start-api --port 3000
```

The API is available at `http://localhost:3000`. All API endpoints respond the same way they do in AWS.

> **First run:** SAM downloads a Docker image for Node.js 22. This takes a few minutes; subsequent starts are fast.

Deterministic functions (`listProducts`, `calculateMargin`, `simulatePromotion`) work without Bedrock credentials. Only `interpretScenario` and `explainResult` require real AWS Bedrock access.

### Frontend

```bash
cd frontend
npm run dev          # starts http://localhost:8000 (Python HTTP server)
```

If the backend is not running, the frontend automatically loads `src/data/products.json` as the product catalog. Manual scenario forms continue to work; Bedrock-dependent features show a graceful fallback message.

### Load demo data

After starting the local API, seed the DynamoDB table (or local DynamoDB) with the three coffee shop demo products:

```bash
./scripts/load-test-data.sh
```

---

## Running Tests

**Backend (983 tests):**

```bash
cd backend
npm test                # run all unit and integration tests once
npm run test:watch      # re-run on file changes
npm run test:coverage   # generate coverage report
```

**Frontend (239 tests):**

```bash
cd frontend
npm test
```

All financial formula tests run against known inputs with expected outputs. If a formula test fails, the calculation logic is broken — do not adjust the test to make it pass.

---

## Deployment

### First-time setup

> **Demo actual:** la web publicada en [https://margin-wise-web.amplify.app/](https://margin-wise-web.amplify.app/) se desplegó en AWS Amplify por subida manual de ZIP, sin conexión automática al repositorio.

1. **Enable Bedrock model access** in the AWS console under Amazon Bedrock → Model access. Enable the model that matches `BEDROCK_MODEL_ID` (`eu.anthropic.claude-haiku-4-5-20251001-v1:0`). Note: the backend is deployed in `eu-north-1`; Bedrock access is currently limited by quota and has not been verified end-to-end.

2. **Create an S3 bucket** for SAM artifacts (replace `<your-bucket>`):

   ```bash
   aws s3 mb s3://<your-bucket> --region us-east-1
   ```

3. **Deploy the backend:**

   ```bash
   ./scripts/deploy-backend.sh --env prod
   ```

   This runs `sam build && sam deploy --guided` on the first run. SAM saves your choices to `backend/samconfig.toml` for future deploys. After deployment it writes the API Gateway endpoint to `.env.deployed`.

4. **Deploy the frontend:**

   ```bash
   ./scripts/deploy-frontend.sh --env prod
   ```

   Reads `.env.deployed` for the API endpoint, injects it into the built assets, syncs to S3, and invalidates the CloudFront cache.

5. **Load demo data:**

   ```bash
   ./scripts/load-test-data.sh
   ```

### Subsequent deployments

```bash
./scripts/deploy-backend.sh --env prod
./scripts/deploy-frontend.sh --env prod
```

### Deployment environments

Replace `prod` with `dev` or `staging` to deploy to separate environments (each requires its own S3 bucket and DynamoDB table).

---

## Documentation

| Document | Location |
|----------|----------|
| **Hackathon narrative and capability summary** | [HACKATHON.md](HACKATHON.md) |
| **Step-by-step demo guide with expected values** | [DEMO.md](DEMO.md) |
| Product vision and scope | [docs/01-vision-y-alcance.md](docs/01-vision-y-alcance.md) |
| Functional requirements | [docs/02-requisitos-funcionales.md](docs/02-requisitos-funcionales.md) |
| Technical architecture | [docs/03-arquitectura-tecnica.md](docs/03-arquitectura-tecnica.md) |
| Security and responsible use | [docs/04-seguridad-y-uso-responsable.md](docs/04-seguridad-y-uso-responsable.md) |
| Demo and deployment plan | [docs/05-demo-y-plan-de-implementacion.md](docs/05-demo-y-plan-de-implementacion.md) |
| Backend setup guide | [backend/README.md](backend/README.md) |
| Frontend setup guide | [frontend/README.md](frontend/README.md) |

---

## Key Formulas

All calculations use [decimal.js](https://mikemcl.github.io/decimal.js/) to avoid floating-point rounding errors. Values are rounded to two decimal places for display only.

```
cost_base      = costInsumos + costEmpaque + costOperativo
commission     = price × commissionPercent / 100 + commissionFixed
cost_total     = cost_base + commission
profit         = price − cost_total
margin_percent = (profit / price) × 100
```

**2×1 promotion:**

```
operation_revenue = price × 1          (customer pays for one unit)
operation_cost    = cost_base × 2      (business delivers two units)
operation_profit  = operation_revenue − operation_cost
operation_margin  = (operation_profit / operation_revenue) × 100
```

**Target price (inverse margin):**

```
required_price = cost_total / (1 − targetMarginPercent / 100)
```

Every result includes a `formulaVersion` field (`"1.0"`) for traceability. The AI model never performs financial calculations — it only interprets natural language and generates explanations.

---

## Rentability Classification

Thresholds are set via environment variables (`RENTABILITY_THRESHOLD_SAFE`, `RENTABILITY_THRESHOLD_CAUTION`) and are never invented by the AI.

| Classification | Condition | Recommendation |
|---|---|---|
| `profitable` | margin ≥ 40% | ✓ Proceed |
| `profitable_reduced_margin` | 20% ≤ margin < 40% | ⚠ Review |
| `unprofitable` | margin < 20% | ✗ Not recommended |

Default thresholds (40% / 20%) can be overridden at deploy time via SAM parameters or environment variables.

---

## Uso de Kiro

El proyecto usa [Kiro IDE](https://kiro.dev) como entorno de desarrollo. La carpeta `.kiro/` contiene la configuración verificable:

- **`.kiro/steering/`**: cuatro archivos de reglas de desarrollo (`product.md`, `tech.md`, `structure.md`, `documentation-maintenance.md`). Definen el stack, la arquitectura, las convenciones de código y los criterios de documentación.
- **`.kiro/specs/`**: cuatro specs con documentos de requisitos, diseño o tareas: `marginwise-mvp`, `marginwise-mvp-design`, `marginwise-hackathon` y `marginwise-delivery`.
- **`.kiro/hooks/`**: dos hooks automáticos (`close-issues-after-spec-task.json`, `update-docs-after-spec-task.json`) que se activan al completar tareas de un spec.
- **`.kiro/skills/`**: dos skills instaladas: `actualizar-documentacion` y `cerrar-issues`.

---

## Currency

The MVP uses Argentine Pesos (ARS) as the default currency. All prices and costs are in ARS. The currency symbol and format are displayed explicitly in the UI. Future versions may support multiple currencies.
