# Implementation Plan: MarginWise Delivery

## Overview

This plan closes the gap between the existing backend (Lambda / API Gateway / DynamoDB / Bedrock) and a fully working frontend by implementing Manual Mode (browser-local engine) and AWS Mode with graceful 503 fallback. The plan is split into two phases: Phase 1 completes Manual Mode and all UI enhancements; Phase 2 adds the AWS-specific integrations, route alignment, and documentation.

All backend files (`backend/src/`) are complete and must not be modified. `APIClient.prototype` must not be modified. The `margin-wise-web-v2/` directory must not be touched.

## Tasks

- [x] 1. Add `build:engine` npm script to `frontend/package.json`
  - Open `frontend/package.json` and add `"build:engine": "node ../scripts/build-local-engine.js"` to the `scripts` object; no other changes to the file
  - _Requirements: Req 1 AC-1_

- [x] 2. Create the Local Engine build script

  - [x] 2.1 Create `scripts/build-local-engine.js` — file reading and concatenation
    - Use only Node.js built-ins (`fs`, `path`)
    - Read source files in this exact order: `node_modules/decimal.js/decimal.js` (from `frontend/`), then `../backend/src/lib/pricingEngine.js`, `../backend/src/lib/formulas.js`, `../backend/src/lib/rentabilityClassifier.js`, `../backend/src/lib/validation.js`
    - For each backend file, strip top-level `require(...)` calls and `module.exports = ...` assignments using string replacement (no dynamic requires exist in those files)
    - _Requirements: Req 1 AC-1, AC-2_

  - [x] 2.2 Wrap output in IIFE and write `engine.bundle.js`
    - Continue in `scripts/build-local-engine.js`: wrap the concatenated content in an IIFE: `(function(global) { /* all sources */ global.MarginWiseEngine = { calculateMarginForProduct, simulateDiscountScenario, simulate2x1Promotion, simulateCombo, findTargetPrice, classifyRentability, validateProduct }; })(typeof window !== 'undefined' ? window : global);`
    - Write the output to `frontend/src/js/engine.bundle.js`
    - Exit code 1 with the failing path printed to stderr on any missing file, write error, or uncaught exception; exit 0 on success
    - _Requirements: Req 1 AC-3, AC-6_

  - [x] 2.3 Run `npm run build:engine` and verify the bundle
    - Run `npm run build:engine` from `frontend/` and confirm `engine.bundle.js` is created
    - Confirm `calculateMarginForProduct`, `simulateDiscountScenario`, `simulate2x1Promotion`, `simulateCombo`, `findTargetPrice`, `classifyRentability`, `validateProduct` are all exposed on `window.MarginWiseEngine` in a browser-like environment
    - _Requirements: Req 1 AC-1, AC-2_

  - [ ]* 2.4 Write unit tests for the build script (`scripts/build-local-engine.test.js`)
    - Test: output file `frontend/src/js/engine.bundle.js` exists after a successful run
    - Test: the IIFE defines `MarginWiseEngine` with all seven expected functions when evaluated in a Node.js environment with a mock `global`
    - Test: the script exits with code 1 when a source file path is missing
    - _Requirements: Req 1 AC-1, AC-2, AC-6_

  - [ ]* 2.5 Write property test for Local Engine determinism (`frontend/tests/property/manualClient.property.test.js`)
    - **Property 1: Local Engine Determinism** — for any valid product record and discount scenario parameters, two calls with identical inputs return Result_Contracts with identical JSON
    - Use `fast-check` with a valid-product arbitrary; run minimum 100 iterations
    - _Requirements: Req 1 AC-5_

- [x] 3. Create `ManualClient` class

  - [x] 3.1 Create `frontend/src/js/manualClient.js` — constructor, catalog loading, and helpers
    - Implement `constructor()`: initialize `this._catalogCache = null` and call `this._loadThresholds()` which reads `window.APP_CONFIG.thresholds` defaulting to `{ safe: 40, caution: 20 }`
    - Implement `listProducts()`: on first call, `fetch('data/products.json')`, cache the array in `this._catalogCache`; on subsequent calls return the cache; reject with `{ status: res.status, code: 'CATALOG_LOAD_ERROR', message: '...' }` if fetch fails
    - Implement `_getProduct(productId)`: scan `this._catalogCache` for matching `productId`; throw `{ status: 404, code: 'PRODUCT_NOT_FOUND', message: 'Producto no encontrado.' }` if not found
    - Implement `_validateDiscount(d)`: throw `{ status: 400, code: 'INVALID_PARAMETER', message: 'discountPercent inválido.' }` if `d` is not a number in `[0, 100]`
    - _Requirements: Req 3 AC-1, AC-2, AC-4, AC-5_

  - [x] 3.2 Add simulation methods to `ManualClient`
    - Implement `calculateMargin(productId)`: call `_getProduct`, then `window.MarginWiseEngine.simulateDiscountScenario(product, 0, thresholds, classifyRentability)`; serialize all Decimal fields to plain numbers and add `formulaVersion: '1.0'` and `timestamp`
    - Implement `simulateDiscount(productId, discountPercent)`: validate discount, get product, call `window.MarginWiseEngine.simulateDiscountScenario`; serialize result
    - Implement `simulate2x1(productId)`: get product, call `window.MarginWiseEngine.simulate2x1Promotion`; serialize result including `additionalContext.transactionMetrics`
    - Implement `simulateCombo(productIds, quantities, comboDiscount)`: default `quantities` to `Array(productIds.length).fill(1)` when empty; look up each product; call `window.MarginWiseEngine.simulateCombo`; serialize result
    - Implement `calculateTargetPrice(productId, targetMarginPercent)`: validate `targetMarginPercent < 100`; get product; call `window.MarginWiseEngine.findTargetPrice`; serialize result
    - Catch any engine throw and re-throw as `{ status: 400, code: 'CALCULATION_ERROR', message: err.message }`
    - _Requirements: Req 3 AC-3, AC-6, AC-7, AC-8_

  - [x] 3.3 Add module exports to `ManualClient`
    - Add at the bottom of `manualClient.js`: `if (typeof module !== 'undefined' && module.exports) { module.exports = ManualClient; }`
    - Add: `if (typeof window !== 'undefined') { window.ManualClient = ManualClient; }`
    - _Requirements: Req 3 AC-1_

  - [ ]* 3.4 Write unit tests for ManualClient (`frontend/tests/unit/manualClient.test.js`)
    - Café Mediano baseline (price 2500, costInsumos 800, costEmpaque 150, costOperativo 400, commissions zero): expect profit 1150, margin 46.00%
    - Café Mediano 2x1: expect operationRevenue 2500, operationCost 2700, operationProfit −200, operationMarginPercent −8.00, classification `unprofitable`
    - Café Mediano 15% discount: expect scenarioMarginPercent ≈ 36.47%, classification `profitable_reduced_margin`
    - `listProducts()` called twice → `fetch` called exactly once
    - `simulateDiscount` with unknown productId → rejects with `status: 404`
    - `simulateDiscount` with `discountPercent: 101` → rejects with `status: 400`
    - `simulateCombo` with empty quantities array → defaults to `[1, 1]`
    - Classification boundary: 19.99% → `unprofitable`; 20.00% → `profitable_reduced_margin`; 39.99% → `profitable_reduced_margin`; 40.00% → `profitable`
    - _Requirements: Req 3, Req 10_

  - [ ]* 3.5 Write property tests for ManualClient (`frontend/tests/property/manualClient.property.test.js`)
    - **Property 2: ManualClient Resolves Without Network Calls** — after catalog load, all simulation methods resolve without making `fetch` calls; **Validates: Requirements 3.2, 4.3**
    - **Property 3: ManualClient 404 for Unknown Product** — any string not in catalog → rejection with `status: 404`; **Validates: Requirements 3.4**
    - **Property 4: ManualClient 400 for Invalid Parameters** — `discountPercent` outside `[0,100]` → rejection with `status: 400`; **Validates: Requirements 3.5**
    - **Property 5: Result_Contract Structural Equivalence** — all simulation results contain fields `base`, `scenario`, `classification`, `delta`, `formulaVersion`, `thresholdsUsed`, `timestamp`; **Validates: Requirements 3.7**
    - **Property 12: Zero-Discount Identity** — `simulateDiscount(productId, 0)` returns scenario equal to base for all valid products; **Validates: Requirements 16, 3.2**
    - **Property 11: Local Engine JSON Round-Trip** — serialize and deserialize numeric fields; all equal original values; **Validates: Requirements 16**
    - **Property 13: Approximate Inverse Discount Round-Trip** — apply discount D ∈ (0,100) then inverse multiplier; recovered price within 0.01 of original; **Validates: Requirements 16**
    - Use `fast-check`; minimum 100 iterations per property

- [x] 4. Add Mode Selector to `app.js`

  - [x] 4.1 Add mode properties to `MarginWiseApp` constructor
    - Add instance properties `this.mode = null` and `this.activeClient = null` to the constructor, after the existing init lines
    - _Requirements: Req 2 AC-1_

  - [x] 4.2 Implement `_selectMode()` in `app.js`
    - Check `window.APP_CONFIG?.apiBaseUrl` then `process?.env?.VITE_API_BASE_URL`; if a non-empty URL is found set `this.mode = 'aws'` and `this.activeClient = this.apiClient`; otherwise set `this.mode = 'manual'` and `this.activeClient = new ManualClient()`
    - _Requirements: Req 2 AC-2, AC-3, AC-4_

  - [x] 4.3 Implement `_applyModeUI()` in `app.js`
    - In manual mode, hide `form-consulta` (set `hidden = true`, `aria-hidden = 'true'`) and show `form-manual` (set `hidden = false`, remove `aria-hidden`)
    - In AWS mode, leave existing visibility unchanged
    - _Requirements: Req 2 AC-5, AC-6; Req 4 AC-1, AC-2, AC-3_

  - [x] 4.4 Wire mode selection into `init()` and replace `apiClient` calls
    - Call `this._selectMode()` then `this._applyModeUI()` at the top of `init()`, before `_attachEventListeners()` and `loadProducts()`
    - Replace every remaining `this.apiClient.*` call in `_executeIntent()` and `_executeFormScenario()` with `this.activeClient.*`
    - _Requirements: Req 2 AC-1, AC-7_

  - [ ]* 4.5 Write unit tests for mode selector (`frontend/tests/unit/app.test.js`)
    - No URL in `window.APP_CONFIG` → `app.mode === 'manual'` and `app.activeClient instanceof ManualClient`
    - URL present in `window.APP_CONFIG.apiBaseUrl` → `app.mode === 'aws'` and `app.activeClient === app.apiClient`
    - `APIClient.prototype` has no new properties after mode selection
    - _Requirements: Req 2 AC-7_

- [x] 5. Checkpoint — Verify engine and ManualClient work end-to-end in Manual Mode
  - Ensure all tests pass. Confirm that loading `index.html` with no `APP_CONFIG.apiBaseUrl` defined shows only `form-manual` and can run a discount simulation via ManualClient without any HTTP call to the API.
  - Ask the user if anything needs adjustment before continuing.

- [x] 6. Extend `UIController` with new rendering methods

  - [x] 6.1 Add classification label and per-hundred phrase to `renderRentabilityLabels(result)` in `ui.js`
    - Map classification to the exact Spanish label: `profitable` → `"Rentable desde 40 %"`, `profitable_reduced_margin` → `"Margen reducido desde 20 % hasta menos de 40 %"`, `unprofitable` → `"No rentable por debajo de 20 %"`
    - Write label to `document.getElementById('clasificacion-label')`
    - Compute per-hundred phrase from `result.scenario.profit` and `result.scenario.price` (not `marginPercent`): if `profit > 0` → `"Por cada $100 cobrados, ganás $X."`, if `profit < 0` → `"Por cada $100 cobrados, perdés $X."`, if `profit === 0` → `"Por cada $100 cobrados, el negocio está en equilibrio."`; X = `Math.abs(profit / price * 100).toFixed(2)`
    - Write phrase to `document.getElementById('per-hundred-phrase')`
    - _Requirements: Req 5 AC-1, AC-2, AC-3, AC-4_

  - [x] 6.2 Add sub-minimum warning line to `renderRentabilityLabels(result)` and wire into `renderResults`
    - If `result.scenario.marginPercent > 0 && result.scenario.marginPercent < (result.thresholdsUsed?.caution ?? 20)`, show and populate `document.getElementById('sub-minimum-line')` with `"Este margen está por debajo del mínimo recomendado del 20 %."`, otherwise hide it
    - Call `renderRentabilityLabels(result)` from within the existing `renderResults(result)` method
    - _Requirements: Req 5 AC-5, AC-6_

  - [x] 6.3 Add `render2x1Details(result)` to `UIController`
    - Populate the DOM elements inside `section-2x1-details` using `result.additionalContext.transactionMetrics`: `2x1-operacion-ingreso`, `2x1-operacion-costo`, `2x1-operacion-ganancia`, `2x1-operacion-margen`, `2x1-por-unidad`
    - Use `this._fmt.formatCurrency(...)` for monetary fields and `this._fmt.formatPercent(...)` for `operationMarginPercent`
    - Show the section by setting `hidden = false`; ensure it is hidden on all non-2x1 results
    - Call `render2x1Details(result)` from `renderResults(result)` only when `result.additionalContext?.promotionType === '2x1'`; call `document.getElementById('section-2x1-details').hidden = true` for all other cases
    - _Requirements: Req 7 AC-1, AC-2, AC-3, AC-4_

  - [x] 6.4 Add `renderOperationTotals(result, quantity, scenarioType)` to `UIController` — discount/combo/target-margin branch
    - When `quantity <= 1`, set `document.getElementById('section-operacion-completa').hidden = true` and return
    - For discount / target-margin / combo scenarios: compute `totalRevenue = new Decimal(result.scenario.price).times(quantity)`, same for `totalCost` and `totalProfit` using `result.scenario.cost` and `result.scenario.profit`
    - Populate `operacion-total-ingresos`, `operacion-total-costos`, `operacion-total-ganancia` using `formatCurrency`
    - Apply class `valor-negativo` to `operacion-total-ganancia` when `totalProfit < 0`; remove it otherwise
    - _Requirements: Req 6 AC-4, AC-5; Req 9 AC-1, AC-2, AC-3_

  - [x] 6.5 Add 2x1 branch and delta row to `renderOperationTotals`
    - For `scenarioType === '2x1'`: use `result.additionalContext.transactionMetrics` with `Q/2` promotions: `totalRevenue = new Decimal(tm.operationRevenue).times(quantity / 2)` and similarly for cost and profit
    - Populate the comparison delta row `operacion-comparacion-delta` with the difference between total scenario profit and total base profit (at same Q), show it when base data is present
    - Show the section by setting `hidden = false`
    - _Requirements: Req 6 AC-6; Req 9 AC-4, AC-5_

  - [x] 6.6 Add `showLocalFallbackNotice()` to `UIController`
    - Set `document.getElementById('local-fallback-notice').hidden = false`
    - Set the text content to `"Resultado calculado localmente (el servidor no está disponible)."`
    - Announce via the polite live region
    - _Requirements: Req 13 AC-1_

  - [ ]* 6.7 Write unit tests for the new UIController methods (`frontend/tests/unit/ui.test.js`)
    - Each classification enum → exact Spanish label string (3 cases)
    - Per-hundred phrase: `profit > 0` → ganás phrase; `profit < 0` → perdés phrase; `profit === 0` → equilibrio phrase
    - Sub-minimum line shown when `margin = 15 %`, hidden when `margin = 25 %`
    - `section-2x1-details` is visible after `render2x1Details` with a valid 2x1 result; hidden after `renderResults` with a non-2x1 result
    - `section-operacion-completa` hidden when `Q = 1`, visible when `Q = 2`
    - `valor-negativo` class applied when total profit is negative, absent when positive
    - _Requirements: Req 5, Req 7, Req 9_

  - [ ]* 6.8 Write property test for UIController phrase accuracy (`frontend/tests/property/manualClient.property.test.js`)
    - **Property 6: Per-Hundred Phrase Accuracy** — for any `result.scenario.price > 0` and `result.scenario.profit ≠ 0`, the amount X in the phrase equals `Math.abs(profit / price * 100)` rounded to 2 decimal places; **Validates: Requirements 5.4, 5.6**

- [x] 7. Add quantity validation and 100% discount guard to `app.js`

  - [x] 7.1 Add `_validateQuantity(formData, scenarioType)` method to `MarginWiseApp`
    - Parse `formData.get('quantity')` as `parseInt(raw, 10)`; reject if `isNaN(q) || q < 1 || String(q) !== raw.trim()` with inline error on the quantity field for the active scenario type
    - For `scenarioType === '2x1'`, additionally reject odd values with the error `"En 2x1 las unidades entregadas deben ser pares (mínimo 2)."`
    - Return the validated integer on success; call `this.ui.showError(message, fieldId)` and `return` (never reach calculation) on failure
    - _Requirements: Req 6 AC-2, AC-3; Req 10 AC-10, AC-11_

  - [x] 7.2 Wire `_validateQuantity` into `_executeFormScenario`
    - Call `_validateQuantity` at the top of `_executeFormScenario`, before any client call
    - _Requirements: Req 6 AC-2_

  - [x] 7.3 Add 100% discount guard to `_executeFormScenario`
    - For the `'discount'` case, before the existing `isNaN` check, add: `if (d === 100) { this.ui.showError('Un descuento del 100 % resulta en precio $0, lo que no permite calcular el margen.', 'input-descuento'); return; }`
    - _Requirements: Req 8 AC-1, AC-2, AC-3_

  - [x] 7.4 Pass `quantity` and `scenarioType` to `renderOperationTotals` after a successful result
    - After calling `await this._presentResult(result)`, call `this.ui.renderOperationTotals(result, quantity, scenarioType)`
    - _Requirements: Req 6 AC-4, AC-5, AC-6; Req 9_

  - [ ]* 7.5 Write unit tests for validation (`frontend/tests/unit/app.test.js`)
    - 100% discount: `showError` called with correct message; `activeClient.simulateDiscount` never called
    - Non-integer quantity `"1.5"`: inline error shown; no client call
    - Zero quantity: inline error shown; no client call
    - Negative quantity: inline error shown; no client call
    - Odd quantity in 2x1 scenario (`"31"`): specific error message shown
    - Valid even quantity in 2x1: passes validation and reaches client call
    - _Requirements: Req 6 AC-2, AC-3; Req 8 AC-3_

  - [ ]* 7.6 Write property tests for quantity validation (`frontend/tests/property/manualClient.property.test.js`)
    - **Property 7: Quantity Validation Rejects Non-Positive Integers** — any input that is not a positive integer ≥ 1 triggers inline error without calling any calculation method; **Validates: Requirements 6.2, 10.10**
    - **Property 8: 2x1 Rejects Odd Integers** — any odd integer ≥ 1 triggers exact error message `"En 2x1 las unidades entregadas deben ser pares (mínimo 2)."` **Validates: Requirements 6.3, 10.11**
    - **Property 9: Quantity Scaling Linearity** — for discount/combo scenarios, `totalProfit === new Decimal(scenario.profit).times(Q).toNumber()` for any positive integer Q ≤ 1000; **Validates: Requirements 6.4, 6.6, 9.1**
    - **Property 10: 2x1 Quantity Scaling via Transaction Metrics** — for any even positive integer Q, `totalRevenue = transactionMetrics.operationRevenue × (Q/2)` etc.; **Validates: Requirements 6.5, 7.5**

- [x] 8. Update `index.html` with new DOM sections and script tags

  - [x] 8.1 Add `engine.bundle.js` and `manualClient.js` script tags to `index.html`
    - Add `<script src="js/engine.bundle.js" defer></script>` before the existing `api.js` script tag
    - Add `<script src="js/manualClient.js" defer></script>` immediately after `engine.bundle.js`, before `app.js`
    - _Requirements: Req 1 AC-3; Req 3_

  - [x] 8.2 Add rentability label and per-hundred phrase DOM elements to `index.html`
    - Inside `section-resultados`, after `clasificacion-badge`, add:
      ```html
      <p id="clasificacion-label" class="classification-label" aria-live="polite"></p>
      <p id="per-hundred-phrase" class="per-hundred-phrase"></p>
      <p id="sub-minimum-line" class="sub-minimum-warning" hidden></p>
      ```
    - _Requirements: Req 5_

  - [x] 8.3 Add quantity input fields to each scenario group in `form-manual`
    - For the discount group (`campos-descuento`), add a quantity field with `id="input-cantidad-discount"`, `name="quantity"`, `min="1"`, `step="1"`, `value="1"`, with label, help text (`id="ayuda-cantidad-discount"`), and error container (`id="error-cantidad-discount" role="alert" aria-live="assertive" hidden`)
    - Repeat for 2x1 group with `id="input-cantidad-2x1"` and default value `2`
    - Repeat for combo group with `id="input-cantidad-combo"` and default value `1`
    - Repeat for target-margin group with `id="input-cantidad-target-margin"` and default value `1`
    - Each input must have `aria-required="true"` and `aria-describedby` linking the help text and error IDs
    - _Requirements: Req 6 AC-1, AC-2_

  - [x] 8.4 Add the 2x1 details section to `index.html`
    - Inside `section-resultados`, after the comparison table, add:
      ```html
      <div id="section-2x1-details" hidden aria-labelledby="heading-2x1">
        <h3 id="heading-2x1">Por promoción (2x1)</h3>
        <dl>
          <dt>Ingreso por promoción</dt><dd id="2x1-operacion-ingreso">—</dd>
          <dt>Costo por promoción</dt><dd id="2x1-operacion-costo">—</dd>
          <dt>Ganancia/pérdida por promoción</dt><dd id="2x1-operacion-ganancia">—</dd>
          <dt>Margen por promoción</dt><dd id="2x1-operacion-margen">—</dd>
          <dt>Ganancia/pérdida promedio por unidad entregada</dt><dd id="2x1-por-unidad">—</dd>
        </dl>
      </div>
      ```
    - _Requirements: Req 7_

  - [x] 8.5 Add the Operation Totals section to `index.html`
    - Inside `section-resultados`, after `section-2x1-details`, add:
      ```html
      <div id="section-operacion-completa" hidden aria-labelledby="heading-operacion">
        <h3 id="heading-operacion">Operación completa</h3>
        <dl>
          <dt>Total ingresos</dt><dd id="operacion-total-ingresos">—</dd>
          <dt>Total costos</dt><dd id="operacion-total-costos">—</dd>
          <dt>Total ganancia/pérdida</dt><dd id="operacion-total-ganancia" class="total-ganancia">—</dd>
        </dl>
        <p id="operacion-comparacion-delta" class="comparison-row" hidden></p>
      </div>
      ```
    - _Requirements: Req 9_

  - [x] 8.6 Add the local fallback notice banner to `index.html`
    - Below the main heading, before the product selector section, add:
      ```html
      <div id="local-fallback-notice" role="status" aria-live="polite" hidden class="fallback-notice-local">
        Resultado calculado localmente (el servidor no está disponible).
      </div>
      ```
    - _Requirements: Req 13 AC-1_

- [x] 9. Checkpoint — Verify all Phase 1 acceptance cases in Manual Mode
  - Ensure all unit and property tests pass with `npm test --run` from `frontend/`
  - Confirm the following cases produce correct output end-to-end:
    - Café Mediano no discount Q=1: profit $1.150, margin 46.00% (Req 10 AC-1)
    - Café Mediano no discount Q=30: total revenue $75.000, total profit $34.500 (Req 10 AC-2)
    - Café Mediano 15% discount Q=30: total revenue $63.750, total profit $23.250, classification `profitable_reduced_margin` (Req 10 AC-3)
    - Café Mediano 2x1 Q=2: revenue $2.500, cost $2.700, profit −$200, classification `unprofitable` (Req 10 AC-4)
    - Café Mediano 2x1 Q=30: total revenue $37.500, total cost $40.500, total profit −$3.000 (Req 10 AC-5)
    - Combo Café + Medialuna 10% discount: revenue $3.600, profit $1.650, margin 45.83% (Req 10 AC-12)
  - Ask the user if anything needs adjustment before continuing with Phase 2.

- [x] 10. Phase 2: AWS Route Alignment

  - [x] 10.1 Fix `APIClient.calculateMargin()` route in `frontend/src/js/api.js`
    - Change the URL inside `calculateMargin()` from `/api/margin/calculate` to `/api/scenarios/discount` and add `discountPercent: 0` to the request body
    - Do not modify any other method or `APIClient.prototype`
    - _Requirements: Req 11 AC-1, AC-2_

  - [x] 10.2 Add route-alignment comment block at the top of `backend/template.yaml`
    - Insert the following YAML comment block immediately after the `Description` block, before `Metadata`:
      ```yaml
      # API Route → Handler → api.js Method Mapping
      # GET  /api/products              → listProductsHandler      → APIClient.listProducts()
      # GET  /api/products/{productId}  → listProductsHandler      → APIClient.getProduct()
      # POST /api/products              → createProductHandler     → APIClient.createProduct()
      # POST /api/scenarios/discount    → calculateMarginHandler   → APIClient.simulateDiscount()
      #                                                            → APIClient.calculateMargin() [discount=0]
      # POST /api/scenarios/target-margin → calculateMarginHandler → APIClient.calculateTargetPrice()
      # POST /api/scenarios/2x1         → simulatePromotionHandler → APIClient.simulate2x1()
      # POST /api/scenarios/combo       → simulatePromotionHandler → APIClient.simulateCombo()
      # POST /api/query/interpret       → interpretScenarioHandler → APIClient.interpretQuery()
      # POST /api/query/explain         → explainResultHandler     → APIClient.explainResult()
      ```
    - _Requirements: Req 11 AC-3_

- [x] 11. Phase 2: 503 Fallback in AWS Mode

  - [x] 11.1 Instantiate `ManualClient` in `MarginWiseApp` constructor for fallback use
    - Add `this.manualClient = new ManualClient()` to the constructor, independent of mode selection
    - This ensures the fallback client is always available even when running in AWS mode
    - _Requirements: Req 13 AC-1_

  - [x] 11.2 Add `_executeWithFallback(awsCall, manualCall)` to `app.js`
    - Accept two functions: `awsCall` (uses `this.activeClient` in AWS mode) and `manualCall` (the same call via `this.manualClient`)
    - Try `awsCall()`; on `err.status === 503` or `err.type === 'NetworkError'`, call `manualCall()` and then `this.ui.showLocalFallbackNotice()`; re-throw any other error
    - Wrap all simulation calls in `_executeIntent` and `_executeFormScenario` with this fallback when `this.mode === 'aws'`
    - _Requirements: Req 13 AC-1, AC-3_

  - [x] 11.3 Extend the `loadProducts()` catch block to show the catalog fallback notice
    - When the existing `catch (apiError)` block fires for a 503, after loading fallback products, show the text `"Catálogo cargado localmente (el servidor no está disponible)."` in a notice element (reuse `local-fallback-notice` or add `id="catalog-fallback-notice"`)
    - _Requirements: Req 13 AC-2_

  - [x] 11.4 Add interpret+explain contract handling to `_executeIntent` in `app.js`
    - At the top of `_executeIntent`, check: if `interpretation.result && !interpretation.clarificationNeeded`, return `interpretation.result` directly without a second simulation call
    - For `explainResult` 503 in `_presentResult`, the existing silent `catch` already handles this; verify it still suppresses the error without blocking result rendering
    - _Requirements: Req 12 AC-2, AC-3, AC-4_

  - [ ]* 11.5 Write integration tests for 503 fallback (`frontend/tests/integration/fallback.test.js`)
    - Mock `fetch` to return 503 for `/api/scenarios/discount`; verify ManualClient result is returned and `local-fallback-notice` becomes visible
    - Mock `fetch` to return 503 for `/api/products`; verify products.json is loaded and catalog notice shown
    - Mock interpret response with `result` field present; verify no second simulation fetch is made
    - Mock interpret response without `result` field; verify simulation endpoint is called
    - _Requirements: Req 12 AC-2, AC-3; Req 13 AC-1, AC-2_

- [x] 12. Phase 2: Documentation

  - [x] 12.1 Add **"Despliegue en AWS"** section to `backend/README.md`
    - Cover: AWS region selection; enabling Bedrock Claude model access; loading Demo_Catalog into DynamoDB with `scripts/load-test-data.sh`; setting `FRONTEND_URL` for CORS in `template.yaml`; verifying OPTIONS preflight returns correct CORS headers
    - _Requirements: Req 15 AC-1_

  - [x] 12.2 Add **"Modo Manual vs. Modo AWS"** section to `frontend/README.md`
    - Explain: how to run in Manual Mode (no env var needed); how to set `VITE_API_BASE_URL` to enable AWS Mode; how to run `npm run build:engine` to regenerate the bundle; note that `engine.bundle.js` is a generated file and should not be edited manually
    - _Requirements: Req 15 AC-2_

- [x] 13. Final checkpoint — Ensure all tests pass
  - Run `npm test --run` from both `frontend/` and `backend/` directories; ensure zero failures
  - Ask the user if any requirement needs revisiting before marking delivery complete.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP iteration
- Each task references specific requirements for traceability
- Checkpoints provide natural review points with the user
- Property tests use `fast-check`; a minimum of 100 iterations per property is required
- `engine.bundle.js` is a build artifact — add it to `.gitignore` or commit a pre-built version as appropriate for the team's workflow
- The `ManualClient` must always be instantiated in the `app.js` constructor (not only in manual mode) so the 503 fallback in AWS mode has a client ready to use
- All monetary Operation Total computations use `Decimal` from the browser-loaded engine bundle to avoid floating-point drift

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2"] },
    { "id": 3, "tasks": ["2.3"] },
    { "id": 4, "tasks": ["2.4", "2.5"] },
    { "id": 5, "tasks": ["3.1"] },
    { "id": 6, "tasks": ["3.2"] },
    { "id": 7, "tasks": ["3.3"] },
    { "id": 8, "tasks": ["3.4", "3.5"] },
    { "id": 9, "tasks": ["4.1"] },
    { "id": 10, "tasks": ["4.2", "4.3"] },
    { "id": 11, "tasks": ["4.4"] },
    { "id": 12, "tasks": ["4.5"] },
    { "id": 13, "tasks": ["5"] },
    { "id": 14, "tasks": ["6.1"] },
    { "id": 15, "tasks": ["6.2"] },
    { "id": 16, "tasks": ["6.3", "6.4"] },
    { "id": 17, "tasks": ["6.5"] },
    { "id": 18, "tasks": ["6.6"] },
    { "id": 19, "tasks": ["6.7", "6.8"] },
    { "id": 20, "tasks": ["7.1"] },
    { "id": 21, "tasks": ["7.2", "7.3"] },
    { "id": 22, "tasks": ["7.4"] },
    { "id": 23, "tasks": ["7.5", "7.6"] },
    { "id": 24, "tasks": ["8.1"] },
    { "id": 25, "tasks": ["8.2", "8.3", "8.4", "8.5", "8.6"] },
    { "id": 26, "tasks": ["9"] },
    { "id": 27, "tasks": ["10.1", "10.2"] },
    { "id": 28, "tasks": ["11.1"] },
    { "id": 29, "tasks": ["11.2", "11.3", "11.4"] },
    { "id": 30, "tasks": ["11.5"] },
    { "id": 31, "tasks": ["12.1", "12.2"] },
    { "id": 32, "tasks": ["13"] }
  ]
}
```
