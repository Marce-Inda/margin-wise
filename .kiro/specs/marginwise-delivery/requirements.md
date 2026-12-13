# Requirements Document

## Introduction

MarginWise Delivery completes the working MVP of MarginWise before December 14, 2026. The feature introduces two operating modes for the existing frontend: a **Manual mode** that runs all calculations in the browser with no backend dependency, and an **AWS mode** that uses the already-implemented Lambda/API Gateway/DynamoDB/Bedrock stack with the manual path as fallback. Manual mode must work and be verified first. AWS mode depends on the same backend that is already deployed and tested.

The frontend lives in `frontend/src/`. The reference implementation is `margin-wise-web-v2/js/local.js`. The backend in `backend/src/` is complete and must not be modified as part of this feature.

## Glossary

- **Manual_Mode**: Operating mode in which all margin calculations execute inside the browser using a bundled engine; no HTTP calls are made during scenario simulations.
- **AWS_Mode**: Operating mode in which simulations are delegated to Lambda via API Gateway; Bedrock is used for natural language interpretation and result explanation.
- **ManualClient**: A JavaScript object that implements the same method interface as `APIClient` but resolves every call with locally computed results using `Local_Engine`.
- **APIClient**: The existing HTTP client in `frontend/src/js/api.js` that calls Lambda endpoints; must not be modified by this feature.
- **Local_Engine**: A browser-compatible JavaScript bundle derived from `backend/src/lib/pricingEngine.js`, `formulas.js`, and `validation.js`, packaged with `decimal.js`, exposing the same calculation functions those modules export.
- **Mode_Selector**: The startup logic in `app.js` that decides between Manual_Mode and AWS_Mode by inspecting whether a valid API base URL is configured.
- **Result_Contract**: The structured JSON object returned by any simulation: `{ base, scenario, classification, delta, formulaVersion, additionalContext? }`.
- **Rentability_Classification**: One of three string values assigned to a scenario: `profitable` (margin ≥ 40 %), `profitable_reduced_margin` (20 % ≤ margin < 40 %), or `unprofitable` (margin < 20 %).
- **Classification_Label**: The deterministic Spanish phrase displayed in the UI for each Rentability_Classification.
- **Per_Hundred_Phrase**: A deterministic Spanish sentence computed from actual income and profit values describing gain, loss, or break-even per $100 collected.
- **Quantity_Field**: An integer input field (minimum 1) that multiplies single-unit scenario results to produce totals for a given volume.
- **Operation_Total**: Revenue, cost, and profit figures calculated as single-unit results multiplied by the Quantity_Field value, computed in full monetary precision.
- **Transaction_Metrics**: The fields in `additionalContext.transactionMetrics` for a 2x1 promotion: `operationRevenue`, `operationCost`, `operationProfit`, `operationMarginPercent`.
- **Threshold_Safe**: The configurable margin percentage boundary above which a scenario is `profitable`; default 40.
- **Threshold_Caution**: The configurable margin percentage boundary above which a scenario is `profitable_reduced_margin`; default 20.
- **Build_Script**: A reproducible Node.js script (e.g., `scripts/build-local-engine.js` or an npm script) that bundles Local_Engine into `frontend/src/js/engine.bundle.js`.
- **Demo_Catalog**: The three synthetic products in `frontend/src/data/products.json` (Café Mediano, Medialuna, Cortado).

---

## Requirements

### Requirement 1: Local Engine Bundle

**User Story:** As a developer, I want a reproducible build command that packages the backend calculation logic for browser use, so that the frontend can run deterministic calculations without a server.

#### Acceptance Criteria

1. WHEN the Build_Script is executed with `npm run build:engine` from the `frontend/` directory, THE Build_Script SHALL produce `frontend/src/js/engine.bundle.js` as a self-contained IIFE that exposes `window.MarginWiseEngine`.

2. THE Local_Engine exposed as `window.MarginWiseEngine` SHALL include the following functions with identical signatures and behavior to their backend counterparts:
   - `calculateMarginForProduct(product)` — from `pricingEngine.js`
   - `simulateDiscountScenario(product, discountPercent, thresholds, classifyRentability)` — from `formulas.js`
   - `simulate2x1Promotion(product, thresholds, classifyRentability)` — from `formulas.js`
   - `simulateCombo(products, quantities, comboDiscountPercent, thresholds, classifyRentability)` — from `formulas.js`
   - `findTargetPrice(product, targetMarginPercent, thresholds, classifyRentability)` — from `formulas.js`
   - `classifyRentability(marginPercent, thresholds)` — from `rentabilityClassifier.js`
   - `validateProduct(product)` — from `validation.js`

3. THE Local_Engine bundle SHALL include `decimal.js` so that no additional script tags are required; the bundle SHALL be loadable as a plain `<script src="...">` without a module bundler.

4. WHEN `calculateMarginForProduct` is called with the Café Mediano product (`price: 2500`, `costInsumos: 800`, `costEmpaque: 150`, `costOperativo: 400`, commissions zero), THE Local_Engine SHALL return `marginPercent` equal to exactly 46.00 %.

5. FOR any product record P and scenario parameters S, applying the Local_Engine calculation SHALL produce the same numeric result as the equivalent backend Lambda call when both receive identical inputs.

6. IF the Build_Script encounters a missing source file or bundling error, THEN THE Build_Script SHALL exit with a non-zero code and print the failing file path to stderr.

---

### Requirement 2: Mode Selection at Startup

**User Story:** As an operator, I want the application to start in Manual_Mode when no API URL is configured and in AWS_Mode when one is provided, so that I can run the app in both environments without changing source code.

#### Acceptance Criteria

1. WHEN `app.js` initialises, THE Mode_Selector SHALL check for an API base URL in the following priority order:
   - `window.APP_CONFIG.apiBaseUrl` (runtime injection)
   - Build-time environment variable `VITE_API_BASE_URL`

2. IF no non-empty API base URL is found by the Mode_Selector, THEN THE application SHALL enter Manual_Mode and SHALL NOT instantiate `APIClient` or make any HTTP requests during scenario execution.

3. IF a non-empty API base URL is found, THEN THE application SHALL enter AWS_Mode and use `APIClient` for all simulation calls, with the Manual_Mode path available as fallback.

4. THE Mode_Selector SHALL NOT modify `APIClient.prototype` or any method of the existing `APIClient` class.

5. WHEN the application starts in Manual_Mode, THE `ManualClient` SHALL be instantiated and stored as the active client object used throughout the session.

6. WHEN the application starts in AWS_Mode, THE existing `APIClient` instance SHALL be the active client; `ManualClient` SHALL be used only when the API returns an error.

7. THE Mode_Selector detection logic SHALL be covered by unit tests that verify both branches (URL present, URL absent) without requiring a real HTTP server.

---

### Requirement 3: ManualClient Interface

**User Story:** As a frontend developer, I want a ManualClient that mirrors the APIClient interface, so that app.js can call the same methods regardless of mode.

#### Acceptance Criteria

1. THE `ManualClient` class SHALL implement the following methods with the same signatures as `APIClient`:
   - `listProducts()` → resolves with `{ products: Array }` from `frontend/src/data/products.json`
   - `calculateMargin(productId, params)` → resolves with a Result_Contract
   - `simulateDiscount(productId, discountPercent)` → resolves with a Result_Contract
   - `simulate2x1(productId)` → resolves with a Result_Contract
   - `simulateCombo(productIds, quantities, comboDiscount)` → resolves with a Result_Contract
   - `calculateTargetPrice(productId, targetMarginPercent)` → resolves with a Result_Contract

2. ALL `ManualClient` methods SHALL return Promises that resolve synchronously (via `Promise.resolve(...)`) without making any `fetch` or `XMLHttpRequest` calls.

3. WHEN `ManualClient.listProducts()` is called, THE method SHALL load `frontend/src/data/products.json` using a single `fetch` call; subsequent calls within the same session MAY use a cached copy.

4. WHEN any `ManualClient` simulation method is called with a `productId` that does not exist in the loaded catalog, THE method SHALL reject with an error object `{ status: 404, code: 'PRODUCT_NOT_FOUND', message: 'Producto no encontrado.' }`.

5. WHEN any `ManualClient` simulation method is called with invalid parameters (e.g., `discountPercent` outside 0–100), THE method SHALL reject with an error object `{ status: 400, code: 'INVALID_PARAMETER', message: '<field> inválido.' }`.

6. THE `ManualClient` SHALL use `Local_Engine` for all calculations; it SHALL NOT reimplement any formula itself.

7. THE Result_Contract returned by each `ManualClient` method SHALL be structurally identical to the contract returned by the corresponding Lambda handler for the same inputs.

8. WHEN the `ManualClient` is asked to perform a `simulateCombo`, THE quantities parameter SHALL default to `[1, 1, …]` (one per product) if an empty array is supplied.

---

### Requirement 4: Manual Mode UI Behaviour

**User Story:** As a business owner using Manual_Mode, I want a clean form-only interface so that I can simulate scenarios without needing a backend.

#### Acceptance Criteria

1. WHILE the application is in Manual_Mode, THE Frontend_Application SHALL hide the natural language query section (the "Preguntá en lenguaje natural" panel and its submit button).

2. WHILE the application is in Manual_Mode, THE manual scenario form SHALL be visible immediately on page load without requiring the user to click any toggle or fallback button.

3. WHILE the application is in Manual_Mode, WHEN a scenario form is submitted, THE Frontend_Application SHALL make zero HTTP requests (excluding the initial `products.json` load).

4. WHILE the application is in AWS_Mode, THE natural language query section SHALL be visible and functional.

5. WHILE the application is in AWS_Mode, IF the natural language endpoint returns a 503 error, THEN THE Frontend_Application SHALL display the manual form with a message "Interpretación de lenguaje natural no disponible. Usá el formulario." and SHALL continue to allow form-based simulations.

---

### Requirement 5: Rentability Labels and Per-Hundred Phrase

**User Story:** As a business owner, I want plain-language labels and a per-$100 phrase on every result, so that I can instantly understand the profitability of a scenario.

#### Acceptance Criteria

1. WHEN a Result_Contract with `classification: 'profitable'` is rendered, THE Frontend_Application SHALL display the Classification_Label: **"Rentable desde 40 %"**.

2. WHEN a Result_Contract with `classification: 'profitable_reduced_margin'` is rendered, THE Frontend_Application SHALL display the Classification_Label: **"Margen reducido desde 20 % hasta menos de 40 %"**.

3. WHEN a Result_Contract with `classification: 'unprofitable'` is rendered, THE Frontend_Application SHALL display the Classification_Label: **"No rentable por debajo de 20 %"**.

4. WHEN a Result_Contract is rendered, THE Frontend_Application SHALL compute and display a Per_Hundred_Phrase using the scenario's actual `profit` and `price` values (not the rounded `marginPercent`), following these rules:
   - IF profit > 0: **"Por cada $100 cobrados, ganás $X."** where X = `(profit / price) × 100` rounded to 2 decimal places
   - IF profit < 0: **"Por cada $100 cobrados, perdés $X."** where X = absolute value of `(profit / price) × 100` rounded to 2 decimal places
   - IF profit = 0: **"Por cada $100 cobrados, el negocio está en equilibrio."**

5. WHEN the scenario `marginPercent` is positive and less than Threshold_Caution (default 20 %), THE Frontend_Application SHALL display an additional explanatory line: **"Este margen está por debajo del mínimo recomendado del 20 %."**

6. THE Per_Hundred_Phrase calculation SHALL use the same `profit` and `price` values used to compute `marginPercent` in the Result_Contract, ensuring no discrepancy between phrase and displayed percentage.

---

### Requirement 6: Quantity Field

**User Story:** As a business owner, I want to enter the number of units I plan to sell, so that I can see totals for a full batch, not just per-unit figures.

#### Acceptance Criteria

1. THE Frontend_Application SHALL display a Quantity_Field on every scenario form with a default value of:
   - `1` for discount and target-margin scenarios
   - `2` for 2x1 scenarios (representing the two units delivered per promotion)
   - `1` for combo scenarios (representing one complete combo)

2. WHEN a user enters a value in the Quantity_Field, THE value SHALL be validated as a positive integer ≥ 1; non-integer or non-positive values SHALL be rejected with an inline error message linked to the field via `aria-describedby`.

3. FOR 2x1 scenarios, THE Quantity_Field SHALL accept only even integers; IF an odd value is submitted, THEN THE Frontend_Application SHALL display an inline error: **"En 2x1 las unidades entregadas deben ser pares (mínimo 2)."**

4. WHEN a valid Quantity_Field value Q is provided for a discount scenario, THE Frontend_Application SHALL compute and display Operation_Totals:
   - Total revenue = `scenario.price × Q`
   - Total cost = `scenario.cost × Q`
   - Total profit/loss = `scenario.profit × Q`

5. WHEN a valid Quantity_Field value Q is provided for a 2x1 scenario, THE Frontend_Application SHALL interpret Q as the number of units delivered (not promotions), so the number of complete promotions = `Q ÷ 2`, and SHALL display:
   - Total revenue = `transactionMetrics.operationRevenue × (Q ÷ 2)`
   - Total cost = `transactionMetrics.operationCost × (Q ÷ 2)`
   - Total profit/loss = `transactionMetrics.operationProfit × (Q ÷ 2)`

6. WHEN a valid Quantity_Field value Q is provided for a combo scenario, THE Frontend_Application SHALL treat Q as the number of complete combos and SHALL display:
   - Total revenue = `scenario.price × Q`
   - Total cost = `scenario.cost × Q`
   - Total profit/loss = `scenario.profit × Q`

7. ALL Operation_Total monetary values SHALL be computed using integer arithmetic or `decimal.js` to avoid floating-point rounding errors.

---

### Requirement 7: 2x1 Promotion Display

**User Story:** As a business owner, I want 2x1 results to clearly show per-promotion and per-unit figures, so that I understand the real cost of the promotion.

#### Acceptance Criteria

1. WHEN a 2x1 Result_Contract is rendered, THE Frontend_Application SHALL display the following fields from `additionalContext.transactionMetrics`:
   - Ingreso por promoción (operationRevenue)
   - Costo por promoción (operationCost)
   - Ganancia/pérdida por promoción (operationProfit)
   - Margen por promoción (operationMarginPercent)

2. WHEN a 2x1 Result_Contract is rendered, THE Frontend_Application SHALL ALSO display the per-unit average derived from the scenario fields:
   - Ganancia/pérdida promedio por unidad entregada (`scenario.profit`, which equals `operationProfit ÷ 2`)

3. WHEN the Café Mediano product (`price: 2500`, total cost: `1350`) is simulated with a 2x1 promotion, THE displayed values SHALL be:
   - Ingreso por promoción: $2.500
   - Costo por promoción: $2.700
   - Ganancia/pérdida por promoción: −$200
   - Ganancia/pérdida promedio por unidad: −$100
   - Margen: −8 %

4. THE Frontend_Application SHALL label the transaction-level section clearly as **"Por promoción (2x1)"** to distinguish it from per-unit figures.

5. WHEN the Quantity_Field is set to 30 (30 units delivered = 15 promotions) for a Café Mediano 2x1, THE displayed Operation_Totals SHALL be:
   - Total ingresos: $37.500
   - Total costos: $40.500
   - Total ganancia/pérdida: −$3.000

---

### Requirement 8: Discount 100 % Validation

**User Story:** As a business owner, I want the form to prevent a 100 % discount submission when the engine cannot handle a price of zero, so that I receive a clear explanation instead of a technical error.

#### Acceptance Criteria

1. WHEN a user submits a discount scenario with `discountPercent = 100`, THE Frontend_Application SHALL block the submission before calling any calculation and display the inline error: **"Un descuento del 100 % resulta en precio $0, lo que no permite calcular el margen."**

2. THE error message for a 100 % discount SHALL be linked to the discount percentage input field via `aria-describedby` and SHALL set `aria-invalid="true"` on that field.

3. THE Frontend_Application SHALL NOT call `ManualClient.simulateDiscount` or `APIClient.simulateDiscount` when the discount is 100 %.

---

### Requirement 9: Operation Totals Display

**User Story:** As a business owner, I want to see total revenue, cost, and profit for the entire batch I plan to sell, so that I can reason about the full financial impact.

#### Acceptance Criteria

1. WHEN scenario results are rendered alongside a Quantity_Field value Q > 1, THE Frontend_Application SHALL display an **"Operación completa"** section with:
   - Total ingresos (Q × unit revenue)
   - Total costos (Q × unit cost)
   - Total ganancia/pérdida (Q × unit profit)

2. WHEN Q = 1, THE "Operación completa" section SHALL be omitted; only per-unit figures are shown.

3. WHERE the Result_Contract has a `base` scenario with comparable per-unit figures (same product, same cost structure), THE Frontend_Application SHALL display a comparison row showing the difference in total profit between the simulated scenario and the base scenario at the same volume Q.

4. ALL totals SHALL use the same currency format as individual unit values (ARS locale with two decimal places).

5. WHEN total ganancia/pérdida is negative, THE value SHALL be displayed in a visually distinct color (e.g., red) with a negative sign.

---

### Requirement 10: Acceptance Scenario Verification

**User Story:** As a QA engineer, I want all specified acceptance cases to pass in Manual_Mode, so that I can certify the delivery.

#### Acceptance Criteria

1. WHEN Café Mediano (`price: 2500`, `costInsumos: 800`, `costEmpaque: 150`, `costOperativo: 400`, commissions zero) is simulated with quantity 1 at no discount, THE system SHALL produce: revenue $2.500, cost $1.350, profit $1.150, margin 46.00 %.

2. WHEN Café Mediano is simulated at quantity 30 with no discount, THE system SHALL produce: total revenue $75.000, total cost $40.500, total profit $34.500, margin 46.00 %.

3. WHEN Café Mediano is simulated at quantity 30 with a 15 % discount, THE system SHALL produce: total revenue $63.750, total cost $40.500, total profit $23.250, scenario margin 36.47 %, classification `profitable_reduced_margin`.

4. WHEN Café Mediano is simulated with a 2x1 promotion and quantity 2 (one promotion), THE system SHALL produce: revenue $2.500, cost $2.700, profit −$200, margin −8.00 %, classification `unprofitable`.

5. WHEN Café Mediano is simulated with a 2x1 promotion and quantity 30 (15 promotions), THE system SHALL produce: total revenue $37.500, total cost $40.500, total profit −$3.000.

6. WHEN a scenario produces margin 19.99 %, THE classification SHALL be `unprofitable`.

7. WHEN a scenario produces margin 20.00 %, THE classification SHALL be `profitable_reduced_margin`.

8. WHEN a scenario produces margin 39.99 %, THE classification SHALL be `profitable_reduced_margin`.

9. WHEN a scenario produces margin 40.00 %, THE classification SHALL be `profitable`.

10. WHEN a user enters a non-integer or zero quantity, THE Frontend_Application SHALL reject the value with an accessible inline error.

11. WHEN a user enters 31 units for a 2x1 scenario (odd number), THE Frontend_Application SHALL reject with the error defined in Requirement 6 AC 3.

12. WHEN a combo of Café Mediano (qty 1, $2.500) and Medialuna (qty 1, $1.500 price, $600 cost) with a 10 % combo discount is simulated, THE system SHALL produce: revenue $3.600, total cost $1.950, profit $1.650, margin 45.83 %.

---

### Requirement 11: AWS Mode Route Alignment

**User Story:** As a backend developer, I want the frontend API client and the SAM template to reference the same route paths, so that no call fails due to a path mismatch.

#### Acceptance Criteria

1. THE routes called by `APIClient` in `frontend/src/js/api.js` SHALL each correspond to a route defined in `backend/template.yaml`; any route present in one but absent in the other SHALL be identified and either added or removed.

2. WHEN `APIClient.calculateMargin(productId)` is called in AWS_Mode, THE request SHALL be sent to the route that is defined in `backend/template.yaml`; IF `/api/margin/calculate` is not defined there, THEN either `api.js` SHALL be updated to use the correct path or `template.yaml` SHALL be updated to add the route.

3. THE alignment verification SHALL be documented in a comment block at the top of `backend/template.yaml` listing all API routes with their corresponding handler and `api.js` method.

---

### Requirement 12: AWS Mode — Interpret and Explain Contract

**User Story:** As a frontend developer, I want the interpret endpoint to return a complete result so that the frontend can render it without a second API call, so that I avoid an extra round-trip and duplicate computation.

#### Acceptance Criteria

1. WHEN `POST /api/query/interpret` returns a response with `clarificationNeeded: false`, THE response SHALL include a `result` field containing the fully computed Result_Contract in addition to the `interpretation` fields.

2. WHEN the `result` field is present in the interpretation response, THE Frontend_Application SHALL render that Result_Contract directly without making a second simulation call.

3. WHEN the `result` field is absent (e.g., clarification is needed or Bedrock cannot determine intent), THE Frontend_Application SHALL fall back to calling the appropriate simulation endpoint using the extracted parameters.

4. IF the `POST /api/query/explain` endpoint returns a 503, THEN THE Frontend_Application SHALL continue to display the numeric Result_Contract; the absence of an explanation SHALL NOT block result rendering.

---

### Requirement 13: AWS Mode — Local Fallback on 503

**User Story:** As a business owner, I want the app to keep working even if the backend is temporarily unavailable, so that I can continue simulating scenarios.

#### Acceptance Criteria

1. WHEN any simulation endpoint returns a 503 error in AWS_Mode, THE Frontend_Application SHALL automatically retry the same operation using `ManualClient` and SHALL display the result with a non-blocking notice: **"Resultado calculado localmente (el servidor no está disponible)."**

2. WHEN `listProducts()` returns a 503 or network error in AWS_Mode, THE Frontend_Application SHALL load the Demo_Catalog from `frontend/src/data/products.json` and SHALL display: **"Catálogo cargado localmente (el servidor no está disponible)."**

3. THE fallback to `ManualClient` SHALL be transparent to the user except for the informational notice; all result fields and labels SHALL be identical.

---

### Requirement 14: SAM Build Verification

**User Story:** As a DevOps engineer, I want `sam build` to succeed from a clean checkout, so that the deployment is reproducible.

#### Acceptance Criteria

1. WHEN `sam build` is executed from the `backend/` directory on a clean clone (no pre-existing `node_modules`), THE command SHALL complete without errors.

2. THE `backend/template.yaml` SAM template SHALL declare `decimal.js` as a dependency available to all Lambda functions that perform calculations, either via a Lambda Layer or via the function's own `package.json`.

3. WHEN `sam build` completes, THE built Lambda artifacts SHALL include `decimal.js` resolvable at runtime.

4. THE `backend/template.yaml` SHALL document the required environment variables as `Parameters` or in a `README` block: `DYNAMODB_TABLE_NAME`, `BEDROCK_MODEL_ID`, `RENTABILITY_THRESHOLD_SAFE`, `RENTABILITY_THRESHOLD_CAUTION`, `FRONTEND_URL`.

---

### Requirement 15: Deployment Documentation

**User Story:** As a team member setting up the system for the first time, I want clear step-by-step instructions, so that I can deploy both modes without ambiguity.

#### Acceptance Criteria

1. THE `backend/README.md` SHALL include a section **"Despliegue en AWS"** with steps for:
   - AWS region selection
   - Enabling Amazon Bedrock model access for the Claude model specified by `BEDROCK_MODEL_ID`
   - Loading Demo_Catalog data into DynamoDB with the provided script or command
   - Setting CORS origin to the Amplify/CloudFront URL in `template.yaml` or via environment variable `FRONTEND_URL`
   - Verifying that OPTIONS preflight requests return the correct CORS headers

2. THE `frontend/README.md` SHALL include a section **"Modo Manual vs. Modo AWS"** explaining:
   - How to run in Manual_Mode (no environment variable needed)
   - How to configure `VITE_API_BASE_URL` to enable AWS_Mode
   - How to run `npm run build:engine` to regenerate the Local_Engine bundle

3. WHERE a manual step cannot be automated, THE documentation SHALL state the reason and the exact AWS Console path or CLI command required.

---

## Special Sections

### Parser/Serializer Requirements

**Requirement 16.A: Local Engine Round-Trip**

**User Story:** As a developer, I want serialized product data to survive a round-trip through the Local_Engine without data corruption, so that I can trust the results.

#### Acceptance Criteria

1. WHEN a product JSON object is loaded from `products.json`, passed to `Local_Engine.calculateMarginForProduct`, and the numeric fields of the result are serialized back to JSON and deserialized, ALL numeric fields SHALL equal the values computed directly from the original product data.

2. FOR any valid product P, applying `Local_Engine.simulateDiscountScenario(P, 0, thresholds, classifyRentability)` SHALL return a Result_Contract whose `scenario` figures equal the `base` figures, verifying that a zero discount is an identity operation.

3. FOR any valid product P and discount D in (0, 100), applying the discount scenario and then applying the inverse discount `(1 / (1 - D/100) - 1) × 100` as a price multiplier SHALL yield a scenario price within 0.01 of the original price (approximate round-trip, within monetary precision).

---

## Acceptance Criteria Classification

### Property-Based Test Candidates

1. **Requirement 1 — Local Engine determinism**: For any product and scenario parameters, two calls with identical inputs return identical Result_Contracts. Property: same input → same output (no random variance).

2. **Requirement 3 — ManualClient identity under zero discount**: `simulateDiscountScenario(P, 0)` returns `scenario` equal to `base`. Idempotence of zero-discount.

3. **Requirement 6 — Quantity scaling linearity**: For discount scenarios, `Operation_Total profit = scenario.profit × Q` for any positive integer Q. Linear scaling is a metamorphic property.

4. **Requirement 10 — Classification boundary exactness**: For margin values generated from arbitrary valid products, classification boundaries at exactly 20 % and 40 % always assign to the higher category. Edge-case property with generated boundary inputs.

5. **Requirement 16.A — Round-trip serialization**: For any valid product P, `simulate(P, discount=0).scenario ≈ calculateMargin(P).base`. Round-trip / identity property.

### Integration Test Candidates

1. **Requirement 11 — Route alignment**: Verify each `api.js` method hits a defined SAM route. Requires real HTTP server or SAM local; 1–3 representative endpoints.

2. **Requirement 12 — Interpret + explain contract**: Verify that an interpret call with a resolvable query returns a `result` field. Requires Bedrock access; 2 representative queries.

3. **Requirement 13 — 503 fallback**: Verify that a mocked 503 triggers `ManualClient` fallback. 1 scenario per simulation type.

4. **Requirement 14 — SAM build**: `sam build` from clean clone. Single smoke-test execution.

### Example-Based Unit Test Candidates

1. **Requirement 1 AC 4 — Café Mediano baseline**: Known input → known output (46.00 %).

2. **Requirement 7 AC 3 — 2x1 Café Mediano**: Known input → known transaction metrics.

3. **Requirement 10 — All acceptance table rows**: 5 scenarios with known expected values.

4. **Requirement 8 — 100 % discount blocked**: UI form validation rejects before calculation call.

5. **Requirement 5 — Label strings**: Each classification enum maps to its exact Spanish label string.
