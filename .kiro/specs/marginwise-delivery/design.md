# Design Document: MarginWise Delivery

## Overview

MarginWise Delivery closes the gap between the existing backend (Lambda / API Gateway / DynamoDB / Bedrock) and a fully working frontend by introducing two operating modes:

- **Manual Mode**: all calculations execute in the browser using a bundled engine derived from the backend library code. No HTTP calls during simulations. This mode works standalone — no AWS account, no deployment.
- **AWS Mode**: simulations delegate to Lambda via API Gateway, with Manual Mode available as a transparent fallback when any simulation endpoint returns a 503. Bedrock handles natural language interpretation and result explanation; both are optional and degrade gracefully.

The startup logic chooses the mode based on whether a valid API base URL is configured. The same `app.js` class, `UIController`, and `APIClient` serve both modes. `APIClient` is never modified — a new `ManualClient` mirrors its interface so `app.js` remains unaware of which client is active.

This document covers architecture, component relationships, the engine build process, the mode selector, `ManualClient`, UI extensions (rentability labels, quantity field, 2x1 display, 100% discount guard, Operation Totals), AWS route alignment, and the interpret/explain contract.

---

## Architecture

### Component Diagram

```mermaid
graph TD
  subgraph Browser
    HTML[index.html]
    Engine[engine.bundle.js\nwindow.MarginWiseEngine]
    MC[ManualClient\nmanualClient.js]
    AC[APIClient\napi.js — UNCHANGED]
    MS[Mode Selector\nin app.js]
    App[MarginWiseApp\napp.js]
    UI[UIController\nui.js]
    FMT[MarginWiseFormatter\nformatter.js]
    A11Y[AccessibilityUtils\naccessibility.js]
    PJ[products.json\ndata/]
  end

  subgraph AWS
    APIGW[API Gateway]
    LM[Lambda Functions]
    DDB[DynamoDB]
    BR[Bedrock]
  end

  subgraph BuildTime
    BSrc[backend/src/lib/\npricingEngine.js, formulas.js\nrentabilityClassifier.js, validation.js]
    DEP[decimal.js]
    BSCRIPT[scripts/build-local-engine.js]
  end

  BSCRIPT --> |bundles| BSrc
  BSCRIPT --> |includes| DEP
  BSCRIPT --> |outputs| Engine

  HTML --> |loads scripts| Engine
  HTML --> |loads scripts| MC
  HTML --> |loads scripts| AC
  HTML --> |loads scripts| App

  MS --> |no URL| MC
  MS --> |has URL| AC

  App --> |delegates to active client| MC
  App --> |delegates to active client| AC
  App --> |renders via| UI
  UI --> |formats via| FMT
  App --> |announces via| A11Y

  MC --> |calls| Engine
  MC --> |fetches once| PJ

  AC --> |HTTP| APIGW
  APIGW --> LM
  LM --> DDB
  LM --> BR

  App --> |503 fallback| MC
```

### Mode Selection at Startup

```mermaid
flowchart TD
  A[app.js init] --> B{window.APP_CONFIG.apiBaseUrl\nor VITE_API_BASE_URL?}
  B -- No URL found --> C[Manual Mode\nthis.activeClient = new ManualClient]
  B -- URL found --> D[AWS Mode\nthis.activeClient = existingAPIClient]
  C --> E[Hide NL query section\nShow form-manual immediately]
  D --> F[Show NL query section\nForm-manual hidden unless 503]
  E --> G[loadProducts via ManualClient\nfetch products.json once]
  F --> H[loadProducts via APIClient\nFallback to products.json on 503]
```

### Simulation Flow — Manual Mode

```mermaid
sequenceDiagram
  participant User
  participant AppJS as app.js
  participant MC as ManualClient
  participant Engine as MarginWiseEngine
  participant UI as UIController

  User->>AppJS: Submit form-manual
  AppJS->>AppJS: _executeFormScenario(type, formData)
  AppJS->>MC: simulateDiscount(productId, pct) [or other method]
  MC->>MC: Lookup product in cached catalog
  MC->>Engine: simulateDiscountScenario(product, pct, thresholds, classifyRentability)
  Engine-->>MC: Result_Contract (Decimal values)
  MC->>MC: Serialize Decimal → number, add formulaVersion, timestamp
  MC-->>AppJS: Result_Contract
  AppJS->>UI: renderResults(result)
  UI-->>User: Table, badge, labels, per-hundred phrase
```

### Simulation Flow — AWS Mode with 503 Fallback

```mermaid
sequenceDiagram
  participant User
  participant AppJS as app.js
  participant AC as APIClient
  participant MC as ManualClient
  participant UI as UIController

  User->>AppJS: Submit (NL query or form)
  AppJS->>AC: simulateDiscount / simulate2x1 / ...
  AC->>AC: HTTP POST to API Gateway
  alt HTTP 200
    AC-->>AppJS: Result_Contract
    AppJS->>UI: renderResults(result)
  else HTTP 503
    AC-->>AppJS: throw BedrockError / ApiError {status:503}
    AppJS->>MC: Same call with same parameters
    MC-->>AppJS: Result_Contract (local)
    AppJS->>UI: renderResults(result)
    AppJS->>UI: showLocalFallbackNotice("Resultado calculado localmente...")
  end
```

---

## Components and Interfaces

### 1. Local Engine Bundle (`engine.bundle.js`)

**Location:** `frontend/src/js/engine.bundle.js` (generated)  
**Build script:** `scripts/build-local-engine.js`, invoked as `npm run build:engine` from `frontend/`

The bundle is an IIFE that:
1. Embeds `decimal.js` inline (no external dependency)
2. Adapts the four backend library modules to remove `require()` / `module.exports` (the bundler inlines them)
3. Exposes `window.MarginWiseEngine` with the following functions:

```
window.MarginWiseEngine = {
  // from pricingEngine.js
  calculateMarginForProduct(product) → { costBase, commission, costTotal, profit, marginPercent }

  // from formulas.js
  simulateDiscountScenario(product, discountPercent, thresholds, classifyRentability) → Result_Contract
  simulate2x1Promotion(product, thresholds, classifyRentability) → Result_Contract
  simulateCombo(products, quantities, comboDiscountPercent, thresholds, classifyRentability) → Result_Contract
  findTargetPrice(product, targetMarginPercent, thresholds, classifyRentability) → Result_Contract

  // from rentabilityClassifier.js
  classifyRentability(marginPercent, thresholds) → string

  // from validation.js
  validateProduct(product) → { valid, errors }
}
```

**Build script design (`scripts/build-local-engine.js`):**

The script uses Node.js built-ins only (no bundler dependency) and applies a straightforward transform:

1. Read each source file in order: `decimal.js` from `node_modules/decimal.js/decimal.js`, then `pricingEngine.js`, `formulas.js`, `rentabilityClassifier.js`, `validation.js` from `../backend/src/lib/`
2. Strip `require(...)` and `module.exports = ...` statements from backend files using string replacement (the backend files have no dynamic requires; all requires are top-level)
3. Wrap everything in an IIFE:
   ```js
   (function(global) {
     // decimal.js source (self-contained)
     // pricingEngine.js content (require/exports stripped)
     // formulas.js content (require/exports stripped)
     // rentabilityClassifier.js content (require/exports stripped)
     // validation.js content (require/exports stripped)
     global.MarginWiseEngine = {
       calculateMarginForProduct,
       simulateDiscountScenario,
       simulate2x1Promotion,
       simulateCombo,
       findTargetPrice,
       classifyRentability,
       validateProduct
     };
   })(typeof window !== 'undefined' ? window : global);
   ```
4. Write to `frontend/src/js/engine.bundle.js`
5. Exit 0 on success; exit 1 on any missing file, write error, or exception, with the failing path printed to stderr

**Reference:** `margin-wise-web-v2/js/local.js` follows this IIFE pattern and can be inspected to verify the decimal.js embedding approach.

---

### 2. Mode Selector (in `app.js`)

The existing `MarginWiseApp` constructor and `init()` method gain a `_selectMode()` call that runs before `_attachEventListeners()` and `loadProducts()`.

**Contract:**

```js
// In MarginWiseApp constructor:
this.mode = null;          // 'manual' | 'aws'
this.activeClient = null;  // ManualClient | APIClient instance

// _selectMode() logic:
_selectMode() {
  const url =
    (window.APP_CONFIG && window.APP_CONFIG.apiBaseUrl) ||
    (typeof process !== 'undefined' && process.env && process.env.VITE_API_BASE_URL) ||
    null;

  if (url && url.trim() !== '') {
    this.mode = 'aws';
    this.activeClient = this.apiClient; // existing APIClient from constructor
  } else {
    this.mode = 'manual';
    this.activeClient = new ManualClient();
  }
}
```

All subsequent calls to `this.apiClient.*` in `app.js` are replaced with `this.activeClient.*`. `APIClient.prototype` is never touched.

**UI consequence of mode:**

```js
_applyModeUI() {
  const nlSection = document.getElementById('section-consulta');
  const formConsulta = document.getElementById('form-consulta');
  const formManual = document.getElementById('form-manual');
  if (this.mode === 'manual') {
    if (formConsulta) { formConsulta.hidden = true; formConsulta.setAttribute('aria-hidden', 'true'); }
    if (formManual)   { formManual.hidden = false; formManual.removeAttribute('aria-hidden'); }
  }
  // AWS mode: defaults already in HTML (NL visible, manual hidden)
}
```

---

### 3. ManualClient (`frontend/src/js/manualClient.js`)

**Location:** `frontend/src/js/manualClient.js`  
**Loaded via:** `<script src="js/manualClient.js" defer>` added to `index.html` before `app.js`

ManualClient implements the exact same public method signatures as `APIClient`. Every simulation method returns `Promise.resolve(result)` — no `fetch` calls are made except the single `listProducts()` cache load.

```js
class ManualClient {
  constructor() {
    this._catalogCache = null;    // null until first listProducts()
    this._thresholds = this._loadThresholds();
  }

  _loadThresholds() {
    const cfg = window.APP_CONFIG && window.APP_CONFIG.thresholds;
    if (cfg && typeof cfg.safe === 'number' && typeof cfg.caution === 'number') {
      return cfg;
    }
    return { safe: 40, caution: 20 };
  }

  async listProducts() {
    if (!this._catalogCache) {
      const res = await fetch('data/products.json');
      if (!res.ok) throw { status: res.status, code: 'CATALOG_LOAD_ERROR', message: 'No se pudo cargar el catálogo.' };
      const data = await res.json();
      this._catalogCache = Array.isArray(data) ? data : (data.products || []);
    }
    return { products: this._catalogCache };
  }

  async calculateMargin(productId) { ... }
  async simulateDiscount(productId, discountPercent) { ... }
  async simulate2x1(productId) { ... }
  async simulateCombo(productIds, quantities, comboDiscount) { ... }
  async calculateTargetPrice(productId, targetMarginPercent) { ... }
}
```

**Product lookup helper:**

```js
_getProduct(productId) {
  const p = (this._catalogCache || []).find(p => p.productId === productId);
  if (!p) throw { status: 404, code: 'PRODUCT_NOT_FOUND', message: 'Producto no encontrado.' };
  return p;
}
```

**Parameter validation helper:**

```js
_validateDiscount(d) {
  if (typeof d !== 'number' || d < 0 || d > 100) {
    throw { status: 400, code: 'INVALID_PARAMETER', message: 'discountPercent inválido.' };
  }
}
```

**Result serialization:**  
`Local_Engine` returns `Decimal` instances in `costBase`, `commission`, etc. `ManualClient` converts all `Decimal` fields to plain numbers before returning the Result_Contract, matching the JSON-serialized shape from the Lambda handlers.

**Combo `quantities` default:**  
When `simulateCombo` receives an empty array for quantities, it defaults to `Array(productIds.length).fill(1)`.

---

### 4. 503 Fallback in AWS Mode (in `app.js`)

The existing `handleScenarioQuery` and `handleFormBasedScenario` methods are extended with a fallback layer:

```js
async _executeWithFallback(awsCall) {
  try {
    return await awsCall();
  } catch (err) {
    if (err.status === 503 || err.type === 'NetworkError') {
      const result = await awsCall.asFallback(); // same call via ManualClient
      this.ui.showLocalFallbackNotice();
      return result;
    }
    throw err;
  }
}
```

The fallback notice DOM element (`id="local-fallback-notice"`) is added to `index.html` as a non-blocking `role="status"` banner, hidden by default, revealed when fallback fires.

For `listProducts` 503: `app.js` already catches errors in `loadProducts()`; the catch block is extended to call `this.activeClient._loadFallbackProducts()` (which loads `products.json`) and show a catalog fallback notice.

---

### 5. UI Extensions

#### 5a. Rentability Labels and Per-Hundred Phrase

New method added to `UIController`:

```js
renderRentabilityLabels(result) {
  // Classification label (full Spanish description)
  const LABELS = {
    profitable:                "Rentable desde 40 %",
    profitable_reduced_margin: "Margen reducido desde 20 % hasta menos de 40 %",
    unprofitable:              "No rentable por debajo de 20 %"
  };

  // Per-hundred phrase — computed from raw profit and price, not rounded marginPercent
  const profit = result.scenario.profit;    // number
  const price  = result.scenario.price;     // number

  let phrase;
  if (profit > 0) {
    const x = ((profit / price) * 100).toFixed(2);
    phrase = `Por cada $100 cobrados, ganás $${x}.`;
  } else if (profit < 0) {
    const x = (Math.abs(profit / price) * 100).toFixed(2);
    phrase = `Por cada $100 cobrados, perdés $${x}.`;
  } else {
    phrase = "Por cada $100 cobrados, el negocio está en equilibrio.";
  }

  // Sub-minimum caution (uses actual marginPercent from Result_Contract)
  const margin = result.scenario.marginPercent;
  let subMinimumLine = null;
  if (margin > 0 && margin < (result.thresholdsUsed?.caution ?? 20)) {
    subMinimumLine = "Este margen está por debajo del mínimo recomendado del 20 %.";
  }
}
```

New DOM elements added to `index.html` inside `section-resultados`:

```html
<p id="clasificacion-label" class="classification-label" aria-live="polite"></p>
<p id="per-hundred-phrase" class="per-hundred-phrase"></p>
<p id="sub-minimum-line" class="sub-minimum-warning" hidden></p>
```

#### 5b. Quantity Field

A quantity field is inserted into each scenario form group within `form-manual`. It lives as a reusable HTML fragment per scenario type:

```html
<div class="form-field" id="field-cantidad-{type}">
  <label for="input-cantidad-{type}">
    Cantidad de unidades
    <span class="sr-only">(entero positivo)</span>
  </label>
  <input
    type="number"
    id="input-cantidad-{type}"
    name="quantity"
    min="1"
    step="1"
    value="{default}"
    aria-required="true"
    aria-describedby="ayuda-cantidad-{type} error-cantidad-{type}"
  />
  <span id="ayuda-cantidad-{type}" class="help-text">
    Ingresá la cantidad de unidades a vender. Debe ser un número entero ≥ 1.
  </span>
  <p id="error-cantidad-{type}" class="error-text" role="alert" aria-live="assertive" hidden></p>
</div>
```

Defaults: `1` for discount and target-margin, `2` for 2x1, `1` for combo.

Validation logic (added to `app.js` `_executeFormScenario` before calling the client):

```js
_validateQuantity(formData, scenarioType) {
  const raw = formData.get('quantity');
  const q = parseInt(raw, 10);
  if (isNaN(q) || q < 1 || String(q) !== raw.trim()) {
    throw new ValidationError('La cantidad debe ser un número entero mayor o igual a 1.', 'quantity');
  }
  if (scenarioType === '2x1' && q % 2 !== 0) {
    throw new ValidationError(
      'En 2x1 las unidades entregadas deben ser pares (mínimo 2).',
      'quantity'
    );
  }
  return q;
}
```

Operation Totals computation in `UIController.renderOperationTotals(result, quantity, scenarioType)`:

```
Discount/target-margin/combo:
  totalRevenue = scenario.price * Q
  totalCost    = scenario.cost  * Q
  totalProfit  = scenario.profit * Q

2x1 (Q = units delivered, promotions = Q/2):
  totalRevenue = transactionMetrics.operationRevenue * (Q/2)
  totalCost    = transactionMetrics.operationCost    * (Q/2)
  totalProfit  = transactionMetrics.operationProfit  * (Q/2)
```

All multiplications use `Decimal` from the browser-loaded engine bundle to avoid floating-point drift.

The "Operación completa" section (id=`section-operacion-completa`) is hidden when Q=1, shown otherwise.

#### 5c. 2x1 Promotion Display

New method `UIController.render2x1Details(result)`:

```
Section heading: "Por promoción (2x1)"
Fields rendered:
  Ingreso por promoción:          additionalContext.transactionMetrics.operationRevenue
  Costo por promoción:            additionalContext.transactionMetrics.operationCost
  Ganancia/pérdida por promoción: additionalContext.transactionMetrics.operationProfit
  Margen por promoción:           additionalContext.transactionMetrics.operationMarginPercent
  Ganancia/pérdida por unidad:    scenario.profit (= operationProfit ÷ 2)
```

New DOM section added to `index.html` inside `section-resultados`:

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

`renderResults` calls `render2x1Details` when `result.additionalContext?.promotionType === '2x1'`.

#### 5d. 100% Discount Guard

Added to `_executeFormScenario` before any client call:

```js
if (scenarioType === 'discount') {
  const d = parseFloat(formData.get('discountPercent'));
  if (d === 100) {
    this.ui.showError(
      'Un descuento del 100 % resulta en precio $0, lo que no permite calcular el margen.',
      'input-descuento'
    );
    return; // never reaches ManualClient or APIClient
  }
}
```

`UIController.showError` already handles `aria-invalid="true"` and `aria-describedby` linking.

#### 5e. Operation Totals Display

New DOM section in `index.html`:

```html
<div id="section-operacion-completa" hidden aria-labelledby="heading-operacion">
  <h3 id="heading-operacion">Operación completa</h3>
  <dl>
    <dt>Total ingresos</dt><dd id="operacion-total-ingresos">—</dd>
    <dt>Total costos</dt><dd id="operacion-total-costos">—</dd>
    <dt>Total ganancia/pérdida</dt>
    <dd id="operacion-total-ganancia" class="total-ganancia">—</dd>
  </dl>
  <p id="operacion-comparacion-delta" class="comparison-row" hidden></p>
</div>
```

Negative `total ganancia/pérdida` receives class `valor-negativo` (CSS: `color: var(--color-unprofitable)`).

---

### 6. AWS Route Alignment

#### Current discrepancy

`APIClient` calls `/api/margin/calculate` (POST). This route is **not defined** in `backend/template.yaml` — the template only defines `/api/scenarios/discount`, `/api/scenarios/target-margin`, `/api/scenarios/2x1`, `/api/scenarios/combo`, `/api/query/interpret`, `/api/query/explain`, and the product CRUD routes.

**Resolution:** Update `APIClient.calculateMargin()` to call `/api/scenarios/discount` with `discountPercent: 0`. A zero-discount simulation returns a Result_Contract where `scenario` equals `base`, which is semantically equivalent to "calculate margin only." No change to the SAM template is needed. No change to `APIClient.prototype` — only the URL string inside `calculateMargin()` changes.

A route-alignment comment block is added at the top of `backend/template.yaml`:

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

#### Interpret + Explain Contract

`app.js` `_executeIntent` is modified:

```js
async _executeIntent(interpretation) {
  // If interpret already computed the result, use it directly (no second call)
  if (interpretation.result && !interpretation.clarificationNeeded) {
    return interpretation.result;
  }
  // Otherwise dispatch to the appropriate simulation endpoint
  ...existing switch...
}
```

`interpretScenarioHandler` Lambda (backend — read-only change, NOT modifying the backend):  
This contract change requires the backend `interpretScenarioHandler` to include a computed `result` field. Since the backend must not be modified as part of this feature, the frontend handles both cases: `result` present → use it; `result` absent → dispatch to simulation endpoint. The backend improvement is tracked separately.

---

## Data Models

### Result_Contract (unchanged from tech spec)

```json
{
  "base": {
    "price": 2500,
    "cost": 1350,
    "profit": 1150,
    "marginPercent": 46.0,
    "currency": "ARS"
  },
  "scenario": {
    "price": 2000,
    "cost": 1350,
    "profit": 650,
    "marginPercent": 32.5
  },
  "classification": "profitable_reduced_margin",
  "delta": {
    "profitPerUnit": -500,
    "marginPoints": -13.5
  },
  "thresholdsUsed": { "safe": 40, "caution": 20 },
  "formulaVersion": "1.0",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "additionalContext": {
    "promotionType": "2x1",
    "transactionMetrics": {
      "unitsDelivered": 2,
      "unitsCharged": 1,
      "operationRevenue": 2500,
      "operationCost": 2700,
      "operationProfit": -200,
      "operationMarginPercent": -8.0
    }
  }
}
```

### New Files

| File | Type | Purpose |
|---|---|---|
| `frontend/src/js/manualClient.js` | Source | ManualClient class |
| `frontend/src/js/engine.bundle.js` | Generated | IIFE bundle of Local_Engine |
| `scripts/build-local-engine.js` | Build script | Produces engine.bundle.js |

### Modified Files

| File | Change |
|---|---|
| `frontend/src/js/app.js` | Add `_selectMode()`, `_applyModeUI()`, `_executeWithFallback()`, `_validateQuantity()`, 100% discount guard, quantity field handling, Operation Totals trigger |
| `frontend/src/js/ui.js` | Add `renderRentabilityLabels()`, `render2x1Details()`, `renderOperationTotals()`, `showLocalFallbackNotice()` |
| `frontend/src/index.html` | Add `manualClient.js` script tag; add `engine.bundle.js` script tag; add new DOM sections (labels, quantity fields, 2x1 details, operation totals, local fallback notice) |
| `frontend/package.json` | Add `build:engine` npm script |
| `backend/template.yaml` | Add route-alignment comment block at top |

### APP_CONFIG shape

```js
window.APP_CONFIG = {
  apiBaseUrl: "https://xyz.execute-api.us-east-1.amazonaws.com/dev", // optional
  thresholds: { safe: 40, caution: 20 }  // optional, defaults apply
};
```

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Local Engine Determinism

*For any* valid product object P and scenario parameters S, calling the Local_Engine calculation with identical inputs twice SHALL return Result_Contracts with identical numeric values in all fields.

**Validates: Requirements 1.5**

---

### Property 2: ManualClient Resolves Without Network Calls

*For any* valid productId and valid scenario parameters, calling any ManualClient simulation method (after the initial `listProducts()` load) SHALL resolve its Promise without making any `fetch` or `XMLHttpRequest` calls.

**Validates: Requirements 3.2, 4.3**

---

### Property 3: ManualClient 404 for Unknown Product

*For any* string `id` that does not match any `productId` in the loaded catalog, calling any ManualClient simulation method with that `id` SHALL reject with an error object where `status === 404` and `code === 'PRODUCT_NOT_FOUND'`.

**Validates: Requirements 3.4**

---

### Property 4: ManualClient 400 for Invalid Parameters

*For any* `discountPercent` value that is not a number in the range [0, 100], calling `ManualClient.simulateDiscount(productId, discountPercent)` SHALL reject with an error object where `status === 400` and `code === 'INVALID_PARAMETER'`.

**Validates: Requirements 3.5**

---

### Property 5: ManualClient Result_Contract Structural Equivalence

*For any* valid product P and scenario parameters S, the Result_Contract returned by ManualClient SHALL contain the same top-level fields (`base`, `scenario`, `classification`, `delta`, `formulaVersion`, `thresholdsUsed`, `timestamp`) as the contract returned by the equivalent Lambda handler for the same inputs.

**Validates: Requirements 3.7**

---

### Property 6: Per-Hundred Phrase Accuracy

*For any* Result_Contract with `scenario.price > 0` and `scenario.profit ≠ 0`, the numeric amount X displayed in the per-hundred phrase SHALL equal `Math.abs(scenario.profit / scenario.price * 100)` rounded to exactly 2 decimal places.

**Validates: Requirements 5.4, 5.6**

---

### Property 7: Quantity Validation Rejects Non-Positive Integers

*For any* input value that is not a positive integer ≥ 1 (including negative numbers, zero, non-integer decimals, NaN, and strings), the quantity field validation SHALL reject the value and display an accessible inline error without calling any calculation method.

**Validates: Requirements 6.2, 10.10**

---

### Property 8: 2x1 Quantity Rejects Odd Integers

*For any* odd integer value ≥ 1 submitted as the quantity in a 2x1 scenario, the validation SHALL reject the value and display the exact error message: **"En 2x1 las unidades entregadas deben ser pares (mínimo 2)."**

**Validates: Requirements 6.3, 10.11**

---

### Property 9: Quantity Scaling Linearity

*For any* valid product P, any discount/combo scenario S, and any positive integer Q, the Operation_Total values SHALL satisfy:
- `Total revenue = scenario.price × Q`
- `Total cost = scenario.cost × Q`
- `Total profit = scenario.profit × Q`

with all three computed using `Decimal` arithmetic (no floating-point rounding).

**Validates: Requirements 6.4, 6.6, 9.1**

---

### Property 10: 2x1 Quantity Scaling via Transaction Metrics

*For any* valid product P and any even positive integer Q, the 2x1 Operation_Totals SHALL satisfy:
- `Total revenue = transactionMetrics.operationRevenue × (Q / 2)`
- `Total cost = transactionMetrics.operationCost × (Q / 2)`
- `Total profit = transactionMetrics.operationProfit × (Q / 2)`

**Validates: Requirements 6.5, 7.5**

### Property 11: Local Engine JSON Round-Trip

*For any* valid product P, calling `Local_Engine.calculateMarginForProduct(P)`, serializing the numeric result fields to JSON (`JSON.stringify` / `JSON.parse`), and comparing to values computed directly from P SHALL produce equal numbers (within the precision of `JSON.stringify` two-way conversion on 64-bit floats).

**Validates: Requirements 16**
### Property 12: Zero-Discount Identity

*For any* valid product P, calling `Local_Engine.simulateDiscountScenario(P, 0, thresholds, classifyRentability)` SHALL return a Result_Contract where `scenario.price`, `scenario.cost`, `scenario.profit`, and `scenario.marginPercent` equal the corresponding `base` fields.

**Validates: Requirements 16, 3.2**
### Property 13: Approximate Inverse Discount Round-Trip

*For any* valid product P with `price > 0` and any discount D in the open interval (0, 100), applying D to get `scenarioPrice = price × (1 − D/100)` and then applying the inverse multiplier `1 / (1 − D/100)` to `scenarioPrice` SHALL yield a value within 0.01 of the original `price`.

**Validates: Requirements 16**

---

## Error Handling

### Build Script Errors

| Condition | Behavior |
|---|---|
| Missing source file | Print path to stderr, exit 1 |
| Write failure on output file | Print error to stderr, exit 1 |
| Any uncaught exception | Print stack to stderr, exit 1 |

### ManualClient Errors

| Condition | Error object |
|---|---|
| productId not in catalog | `{ status: 404, code: 'PRODUCT_NOT_FOUND', message: 'Producto no encontrado.' }` |
| discountPercent outside [0,100] | `{ status: 400, code: 'INVALID_PARAMETER', message: 'discountPercent inválido.' }` |
| targetMarginPercent ≥ 100 | `{ status: 400, code: 'INVALID_PARAMETER', message: 'targetMarginPercent inválido.' }` |
| Engine throws (e.g. price=0) | Wrapped as `{ status: 400, code: 'CALCULATION_ERROR', message: err.message }` |
| products.json fetch failure | `{ status: err.status, code: 'CATALOG_LOAD_ERROR', message: '...' }` |

### UI Error States

| Trigger | UI action |
|---|---|
| discount = 100% | Inline error on `input-descuento`, aria-invalid set, no calculation |
| quantity not positive integer | Inline error on quantity field, aria-invalid set, no calculation |
| quantity odd in 2x1 | Specific inline error, no calculation |
| Any API 503 in AWS Mode | Transparent retry via ManualClient + non-blocking notice banner |
| ManualClient rejects | `UIController.showResultError()` in results section |
| Engine Decimal overflow (clamped in pricingEngine.js) | Passes through; UI displays clamped value |

### Graceful Degradation Chain

```
NL query path:
  interpretScenario 503 → show form-manual + fallback notice
  explainResult 503     → skip explanation panel (silent)

Simulation path in AWS Mode:
  simulation 503        → retry via ManualClient → show local fallback notice
  ManualClient rejects  → show result error banner

Product load path:
  listProducts 503      → fetch products.json → show catalog fallback notice
  products.json missing → show persistent error "No se pudo cargar el catálogo"
```

---

## Testing Strategy

### Unit Tests

Cover specific examples and edge cases. Location: `frontend/tests/`.

**ManualClient unit tests** (`frontend/tests/unit/manualClient.test.js`):
- Café Mediano baseline: price 2500, cost 1350, profit 1150, margin 46.00%
- Café Mediano 2x1: revenue 2500, cost 2700, profit −200, margin −8.00%, classification `unprofitable`
- Café Mediano 15% discount, Q=30: total revenue 63750, cost 40500, profit 23250, margin 36.47%, `profitable_reduced_margin`
- Café Mediano 2x1, Q=30 (15 promotions): total revenue 37500, cost 40500, profit −3000
- Combo Café Mediano (qty 1) + Medialuna (qty 1, price 1500, cost 600) at 10% combo discount: revenue 3600, cost 1950, profit 1650, margin 45.83%
- Classification boundary: margin 19.99% → `unprofitable`; 20.00% → `profitable_reduced_margin`; 39.99% → `profitable_reduced_margin`; 40.00% → `profitable`
- listProducts called twice → fetch called exactly once
- simulateDiscount with unknown productId → 404
- simulateDiscount with discountPercent=101 → 400
- simulateCombo with empty quantities → defaults to [1,1]

**UIController unit tests** (`frontend/tests/unit/ui.test.js`):
- Classification labels: each enum → exact Spanish string
- Per-hundred phrase: profit>0, profit<0, profit=0
- Sub-minimum line: margin 15% → shown; margin 25% → hidden
- 2x1 details section rendered when additionalContext.promotionType === '2x1'
- Operation Totals section hidden when Q=1, shown when Q=2

**app.js unit tests** (`frontend/tests/unit/app.test.js`):
- Mode selector: no URL → ManualClient instantiated, APIClient not called
- Mode selector: URL present → APIClient is active client
- Mode selector: does not modify APIClient.prototype
- 100% discount blocks call to ManualClient
- Odd quantity blocks 2x1 simulation
- Zero quantity rejected with inline error

**Build script tests** (`scripts/build-local-engine.test.js`):
- Output file exists after successful run
- window.MarginWiseEngine defined in bundled IIFE
- Exit code 1 when a source file is missing

### Property-Based Tests

Property-based tests use **fast-check** (JavaScript PBT library). Location: `frontend/tests/property/`.

Each test runs a minimum of **100 iterations**. Tag comment format: `// Feature: marginwise-delivery, Property N: <property_text>`

**Test file:** `frontend/tests/property/manualClient.property.test.js`

```
Property 1 — Local Engine Determinism
  Arbitraries: fc.record({ productId: fc.string(), name: fc.string(), price: fc.float({min:1}),
    costInsumos: fc.float({min:0}), costEmpaque: fc.float({min:0}),
    costOperativo: fc.float({min:0}), commissionPercent: fc.float({min:0, max:100}),
    commissionFixed: fc.float({min:0}), currency: fc.constant('ARS') })
  Assert: two calls with same product return identical JSON

Property 2 — ManualClient Resolves Without Network Calls
  Arbitraries: fc.constantFrom(...catalogProductIds), valid params per method
  Assert: Promise resolves, fetch not called beyond initial catalog load

Property 3 — ManualClient 404 for Unknown Product
  Arbitraries: fc.string().filter(s => !catalogIds.includes(s))
  Assert: rejection has status 404

Property 4 — ManualClient 400 for Invalid Parameters
  Arbitraries: fc.oneof(fc.float({min:101}), fc.float({max:-0.001}), fc.constant(NaN))
  Assert: rejection has status 400

Property 5 — Result_Contract Structural Equivalence
  Arbitraries: valid products from catalog
  Assert: result has base, scenario, classification, delta, formulaVersion, thresholdsUsed, timestamp

Property 6 — Per-Hundred Phrase Accuracy
  Arbitraries: fc.record({ profit: fc.float(), price: fc.float({min:0.01}) }).filter(p => p.profit !== 0)
  Assert: computed X matches |(profit/price)*100| rounded to 2dp

Property 7 — Quantity Validation Rejects Non-Positive Integers
  Arbitraries: fc.oneof(fc.integer({max:0}), fc.float().filter(f => !Number.isInteger(f) || f < 1))
  Assert: validation throws, no client method called

Property 8 — 2x1 Rejects Odd Integers
  Arbitraries: fc.integer({min:1}).map(n => n*2-1) // odd numbers
  Assert: error message === "En 2x1 las unidades entregadas deben ser pares (mínimo 2)."

Property 9 — Quantity Scaling Linearity
  Arbitraries: valid product + fc.integer({min:1, max:1000})
  Assert: totalProfit === new Decimal(scenario.profit).times(Q).toNumber() (within floating tolerance)

Property 10 — 2x1 Quantity Scaling
  Arbitraries: valid product + fc.integer({min:1, max:500}).map(n => n*2) // even numbers
  Assert: totalRevenue === transactionMetrics.operationRevenue * (Q/2) etc.

Property 11 — JSON Round-Trip
  Arbitraries: valid product
  Assert: JSON.parse(JSON.stringify(result.base.marginPercent)) === result.base.marginPercent

Property 12 — Zero-Discount Identity
  Arbitraries: valid product
  Assert: scenario.price === base.price && scenario.profit === base.profit

Property 13 — Approximate Inverse Discount Round-Trip
  Arbitraries: valid product + fc.float({min:0.001, max:99.999})
  Assert: |recoveredPrice - originalPrice| < 0.01
```

### Integration Tests

Location: `frontend/tests/integration/`

- Route alignment: 3 representative `APIClient` calls against `sam local start-api` verify 200 responses
- 503 fallback: mock `fetch` to return 503 for simulation routes; verify ManualClient result returned and fallback notice shown
- NL interpret contract: mock interpret response with and without `result` field; verify correct path taken

### Smoke Tests

- `npm run build:engine` from `frontend/`: verify `engine.bundle.js` created and `window.MarginWiseEngine` defined
- `sam build` from `backend/`: verify exits 0 and `decimal.js` present in built artifacts
