# MarginWise MVP — Launch Checklist

Pre-launch verification checklist. Each item must be checked off before the application goes live. References point to the specific file, script, or requirement being verified.

---

## 1. Functional Requirements Verification

### RF-01 — Product Catalog
- [ ] `listProducts` Lambda returns all products from DynamoDB (`backend/src/handlers/listProductsHandler.js`)
- [ ] `createProduct` Lambda stores a new product and returns it with a generated `productId` (`backend/src/handlers/createProductHandler.js`)
- [ ] Product schema includes all required fields: `productId`, `name`, `price`, `costInsumos`, `costEmpaque`, `costOperativo`, `commissionPercent`, `commissionFixed`, `currency` (`backend/src/lib/validation.js`)
- [ ] Sample coffee shop catalog (3 products) loads successfully via `scripts/load-test-data.sh`

### RF-02 — Cost Calculation
- [ ] `calculateCostBase` correctly sums `costInsumos + costEmpaque + costOperativo` (`backend/src/lib/pricingEngine.js`)
- [ ] `calculateCommission` correctly computes `price * commissionPercent + commissionFixed` (`backend/src/lib/pricingEngine.js`)
- [ ] `calculateCostTotal` = `costBase + commission` (`backend/src/lib/pricingEngine.js`)
- [ ] All calculations use fixed-point arithmetic (no floating-point rounding errors) — `decimal.js` verified in use

### RF-03 — Margin Calculation
- [ ] `calculateProfit` = `price - costTotal` (`backend/src/lib/pricingEngine.js`)
- [ ] `calculateMarginPercent` = `(profit / price) * 100` (`backend/src/lib/pricingEngine.js`)
- [ ] `calculateMargin` Lambda handler returns structured result matching the Result Contract (`backend/src/handlers/calculateMarginHandler.js`)
- [ ] Response includes `base.price`, `base.cost`, `base.profit`, `base.marginPercent`, and `formulaVersion` fields

### RF-04 — Natural Language Interpretation
- [ ] `interpretScenario` Lambda calls Bedrock and returns a valid intent object (`backend/src/handlers/interpretScenarioHandler.js`)
- [ ] Response schema includes `intent`, `productId`, scenario parameters, and `confidence` (`backend/src/lib/bedrockClient.js`)
- [ ] Falls back gracefully (returns structured error, frontend shows manual form) when Bedrock is unavailable
- [ ] Bedrock model ID set via `BEDROCK_MODEL_ID` environment variable — no hardcoded model names

### RF-05 — Discount Simulation
- [ ] `applyDiscount(basePrice, discountPercent)` returns correct discounted price (`backend/src/lib/formulas.js`)
- [ ] `simulatePromotion` Lambda computes scenario margin at the discounted price (`backend/src/handlers/simulatePromotionHandler.js`)
- [ ] Discount range validated to 0–100% (`backend/src/lib/validation.js`)
- [ ] Response includes `base`, `scenario`, `classification`, `delta.profitPerUnit`, `delta.marginPoints`

### RF-06 — 2x1 Promotion
- [ ] `simulate2x1Promotion(product)` applies formula: `revenue = price_unit`, `cost = cost_unit * 2` (`backend/src/lib/formulas.js`)
- [ ] Result includes per-operation profit and margin percentage
- [ ] Classified correctly against rentability thresholds

### RF-07 — Combo Simulation
- [ ] `simulateCombo(products, quantities, comboDiscount)` bundles multiple products correctly (`backend/src/lib/formulas.js`)
- [ ] Combined cost and revenue calculated per the product schema
- [ ] Combo discount validated before use

### RF-08 — Target Margin
- [ ] `findTargetPrice(product, targetMarginPercent)` returns the minimum price to hit the target margin (`backend/src/lib/formulas.js`)
- [ ] Target margin validated to 0–100% range (`backend/src/lib/validation.js`)
- [ ] Response clearly labels the computed minimum price

### RF-09 — Rentability Classification
- [ ] Thresholds loaded from `RENTABILITY_THRESHOLDS` environment variable — not hardcoded (`backend/src/config/constants.js`, `backend/src/config/env.js`)
- [ ] `profitable`: margin ≥ 40% (`backend/src/lib/rentabilityClassifier.js`)
- [ ] `profitable_reduced_margin`: 20% ≤ margin < 40% (`backend/src/lib/rentabilityClassifier.js`)
- [ ] `unprofitable`: margin < 20% (`backend/src/lib/rentabilityClassifier.js`)
- [ ] Classification included in every result response

### RF-10 — Result Explanation
- [ ] `explainResult` Lambda calls Bedrock and returns a plain-language explanation (`backend/src/handlers/explainResultHandler.js`)
- [ ] Explanation text does not contain hardcoded financial advice or invented prices
- [ ] Falls back gracefully when Bedrock is unavailable — UI still shows the numeric result
- [ ] Explanation references the classification and delta values from the result object

---

## 2. Testing

### Backend Unit Tests
Run `npm test` in `backend/` and confirm all pass:
- [ ] `tests/unit/pricingEngine.test.js` — cost, commission, profit, margin formulas
- [ ] `tests/unit/formulas.test.js` — discount, 2x1, combo, target-price logic
- [ ] `tests/unit/validation.test.js` — all validators with valid, invalid, and boundary inputs
- [ ] `tests/unit/rentabilityClassifier.test.js` — all three classifications plus threshold boundaries
- [ ] `tests/unit/formatters.test.js` — ARS currency formatting and number rounding
- [ ] `tests/unit/calculateMarginHandler.test.js` — handler input validation and response structure
- [ ] `tests/unit/simulatePromotionHandler.test.js` — promotion handler scenarios
- [ ] `tests/unit/listProductsHandler.test.js` — list handler response format
- [ ] `tests/unit/createProductHandler.test.js` — create handler validation and storage
- [ ] `tests/unit/interpretScenarioHandler.test.js` — intent parsing and Bedrock call
- [ ] `tests/unit/explainResultHandler.test.js` — explanation generation and fallback
- [ ] `tests/unit/bedrockClient.test.js` — Bedrock client request/response handling
- [ ] `tests/unit/dynamodbClient.test.js` — DynamoDB client CRUD operations
- [ ] `tests/unit/env.test.js` — environment variable loading and defaults
- [ ] `src/lib/rentabilityClassifier.test.js` — co-located classifier tests

### Backend Integration Tests
Requires a running DynamoDB instance (local or AWS):
- [ ] `tests/integration/dynamodbClient.test.js` — round-trip read/write to DynamoDB
- [ ] `tests/integration/handlers.test.js` — Lambda handler → DynamoDB flows
- [ ] `tests/integration/bedrockIntegration.test.js` — Lambda handler → Bedrock flows (requires Bedrock access)

### End-to-End Tests
- [ ] `tests/e2e/e2e.test.js` — full flow from API request through Lambda to response

### Frontend Tests
Run `npm test` in `frontend/` and confirm all pass:
- [ ] `tests/formatter.test.js` — ARS number and currency formatting
- [ ] `tests/api.test.js` — API client calls with mocked responses
- [ ] `tests/ui.test.js` — DOM rendering and state updates
- [ ] `tests/app.test.js` — application flow and event handling
- [ ] `tests/accessibility.test.js` — automated accessibility checks

### Test Coverage
- [ ] All Lambda business logic paths covered by unit tests
- [ ] No test bypasses real validation by using mocks where real logic should run

---

## 3. Documentation

- [ ] `README.md` (root) — project overview, quick-start, links to sub-READMEs
- [ ] `backend/README.md` — local dev setup, SAM CLI commands, environment variables table, test instructions
- [ ] `frontend/README.md` — local dev setup, build command, environment variables, deployment notes
- [ ] `.env.example` (root and `frontend/`) — all required variables listed with descriptions, no real values
- [ ] `docs/01-vision-y-alcance.md` — product vision current and accurate
- [ ] `docs/02-requisitos-funcionales.md` — all RF-01 through RF-10 documented
- [ ] `docs/03-arquitectura-tecnica.md` — architecture diagram or description reflects deployed resources
- [ ] `docs/04-seguridad-y-uso-responsable.md` — IAM policy decisions and data handling documented
- [ ] `docs/05-demo-y-plan-de-implementacion.md` — demo walkthrough steps verified against live app
- [ ] `docs/DEPLOYMENT.md` — step-by-step deployment instructions verified end-to-end
- [ ] `docs/TROUBLESHOOTING.md` — common errors and resolutions documented
- [ ] `backend/template.yaml` — SAM template comments explain each resource and its purpose

---

## 4. Deployment Scripts

Run each script in a clean environment and confirm it completes without errors:
- [ ] `scripts/deploy-backend.sh` — deploys Lambda functions and API Gateway via SAM; verify stack created in AWS Console
- [ ] `scripts/deploy-frontend.sh` — uploads static assets to S3 and invalidates CloudFront cache; verify URL loads
- [ ] `scripts/load-test-data.sh` — seeds DynamoDB with the 3 sample coffee shop products; verify via `listProducts` API call
- [ ] Re-running each script is idempotent (no duplicate resources, no errors on second run)
- [ ] Scripts read all AWS credentials and region from environment variables — no hardcoded values

---

## 5. Accessibility

Manual and automated checks against WCAG 2.1 AA:
- [ ] Keyboard navigation — all interactive controls (buttons, inputs, selects) reachable and operable with Tab / Enter / Space / Arrow keys alone
- [ ] Screen reader — page structure announced correctly (headings, landmarks, form labels) using VoiceOver or NVDA
- [ ] Color contrast — all body text meets 4.5:1 ratio; large text meets 3:1 ratio (verify with browser DevTools or Colour Contrast Analyser)
- [ ] 200% zoom — no content clipped or overlapping at 200% browser zoom; horizontal scrolling not required
- [ ] Form error messages — linked to fields via `aria-describedby` or `aria-errormessage`; announced by screen reader on submit
- [ ] Focus indicators — visible focus ring present on all focusable elements; not suppressed via `outline: none` without replacement
- [ ] Semantic HTML — `<label>` elements associated with every input; `<fieldset>` and `<legend>` used for grouped controls
- [ ] ARIA labels — custom controls without visible text have `aria-label` or `aria-labelledby`
- [ ] Automated scan — `tests/accessibility.test.js` passes with zero violations

---

## 6. Performance Baseline

Record these values in `docs/performance-baseline.md` before go-live. Alert threshold breaches are a blocker.

### Lambda
- [ ] `calculateMargin` cold start < 2 s measured in CloudWatch `Init Duration`
- [ ] `calculateMargin` warm start (p99) < 300 ms
- [ ] `simulatePromotion` warm start (p99) < 300 ms
- [ ] `interpretScenario` warm start (p99) < 5 s (Bedrock call included)
- [ ] `explainResult` warm start (p99) < 5 s (Bedrock call included)

### API Gateway
- [ ] End-to-end API response time (p99) < 500 ms for deterministic endpoints
- [ ] End-to-end API response time (p99) < 10 s for Bedrock-backed endpoints

### DynamoDB
- [ ] `GetItem` latency (p99) < 10 ms
- [ ] `PutItem` latency (p99) < 15 ms
- [ ] `Scan` / `Query` for product catalog < 50 ms with sample data size

### Frontend
- [ ] Initial page load (Largest Contentful Paint) < 2.5 s on a 4G connection
- [ ] No layout shift (CLS < 0.1) during result rendering

---

## 7. Monitoring and Alerting

Verify in the AWS Console before launch:

### CloudWatch Logs
- [ ] Log group exists for each Lambda function (`/aws/lambda/marginwise-*`)
- [ ] Structured JSON logs confirmed in log groups (not plain-text strings)
- [ ] Sensitive data absent from logs: no product pricing details, no full scenario payloads, no user inputs

### Alarms
- [ ] Error rate alarm — fires when Lambda error rate > 5% over 5 minutes for any function
- [ ] Duration alarm — fires when p99 duration exceeds 1 s for `calculateMargin` and `simulatePromotion`
- [ ] Duration alarm — fires when p99 duration exceeds 10 s for `interpretScenario` and `explainResult`
- [ ] 4xx alarm — API Gateway 4xx rate > 10% over 5 minutes triggers notification
- [ ] 5xx alarm — any API Gateway 5xx triggers immediate notification

### Budget Alert
- [ ] AWS Budget alert configured for the account — notifies when monthly spend exceeds defined threshold
- [ ] Bedrock token usage monitored (CloudWatch metric or Bedrock console)

---

## 8. Infrastructure

### SAM Template
- [ ] `backend/template.yaml` validates without errors: `sam validate --lint`
- [ ] All Lambda functions listed with correct handler paths and runtime (`nodejs18.x` or higher)
- [ ] Environment variables referenced from SAM Parameters or SSM — no literal secrets in `template.yaml`
- [ ] `Globals` section sets default timeout and memory appropriate for each function type

### DynamoDB
- [ ] Products table created with correct partition key (`productId`)
- [ ] Table name set via `DYNAMODB_TABLE_NAME` environment variable — not hardcoded in any handler
- [ ] Point-in-time recovery (PITR) enabled on the table
- [ ] Table in the same AWS region as Lambda functions

### IAM
- [ ] Each Lambda execution role grants only the permissions it needs (least privilege):
  - `listProducts` / `createProduct` / `calculateMargin` / `simulatePromotion`: `dynamodb:GetItem`, `dynamodb:PutItem`, `dynamodb:Scan` on the products table only
  - `interpretScenario` / `explainResult`: `bedrock:InvokeModel` on the specific model ARN only
- [ ] No wildcard `*` resources in any Lambda IAM policy
- [ ] IAM policies reviewed and documented in `docs/04-seguridad-y-uso-responsable.md`

### API Gateway
- [ ] CORS configured — `FRONTEND_URL` environment variable used as the allowed origin; wildcard `*` not used in production
- [ ] All routes require HTTPS
- [ ] API stage deployed and URL confirmed reachable

### Frontend Hosting
- [ ] S3 bucket is not publicly accessible directly — CloudFront is the only public entry point
- [ ] CloudFront distribution with HTTPS-only viewer protocol policy
- [ ] `frontend/src/js/api.js` reads API base URL from an environment variable set at build time — no hardcoded API Gateway URL

---

## Sign-off

| Area | Verified by | Date |
|---|---|---|
| Functional requirements | | |
| All tests passing | | |
| Documentation complete | | |
| Deployment scripts tested | | |
| Accessibility verified | | |
| Performance baseline recorded | | |
| Monitoring and alerting configured | | |
| Infrastructure reviewed | | |

> **Go / No-Go decision**: All items above must be checked before marking this release as ready for launch.
