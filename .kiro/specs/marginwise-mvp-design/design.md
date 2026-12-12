# MarginWise MVP: Technical Design

## Overview

MarginWise is a price and promotion simulator that helps small business owners evaluate prices and promotions before publishing them. The MVP consists of a serverless web application deployed on AWS, featuring a deterministic pricing engine, natural language scenario interpretation via Bedrock, and an accessible frontend.

**Core Principle**: Separate deterministic financial calculations (Lambda) from natural language interpretation (Bedrock) and UI presentation (Frontend).

### Architecture Philosophy

- **Determinism First**: All financial calculations are repeatable, verifiable, and testable
- **Separation of Concerns**: Each component has a single responsibility
- **No Financial AI**: Bedrock interprets user intent and explains results; Lambda performs calculations
- **Fail Gracefully**: If Bedrock is unavailable, users can still run simulations via forms
- **Transparent Traceability**: Every result shows inputs, formulas, and outputs

---

## System Architecture

### High-Level Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                        Web Browser                               │
│            (HTML5, CSS3, Vanilla JavaScript)                    │
└───────────────────┬─────────────────────────────────────────────┘
                    │ HTTPS
                    ▼
┌─────────────────────────────────────────────────────────────────┐
│                    CloudFront / S3                               │
│            (Frontend static assets distribution)                │
└─────────────────────────────────────────────────────────────────┘
                    │ HTTPS
                    ▼
┌─────────────────────────────────────────────────────────────────┐
│                   API Gateway                                    │
│        (REST endpoints, CORS, request validation)               │
├─────────────────────────────────────────────────────────────────┤
│ Routes:                                                          │
│  POST   /api/products/list                                      │
│  POST   /api/products/create                                    │
│  POST   /api/margin/calculate                                   │
│  POST   /api/scenario/simulate                                  │
│  POST   /api/scenario/interpret                                 │
│  POST   /api/result/explain                                     │
└───────┬───────────────────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────────────────────────────┐
│                  AWS Lambda (Node.js 18+)                       │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ Handler Layer (thin wrappers)                            │  │
│  │  • listProductsHandler                                   │  │
│  │  • createProductHandler                                  │  │
│  │  • calculateMarginHandler                                │  │
│  │  • simulatePromotionHandler                              │  │
│  │  • interpretScenarioHandler                              │  │
│  │  • explainResultHandler                                  │  │
│  └──────────────────────────────────────────────────────────┘  │
│                        │                                        │
│  ┌──────────────────────▼──────────────────────────────────┐  │
│  │ Business Logic Layer (deterministic)                    │  │
│  │  • pricingEngine.js (formulas, calculations)             │  │
│  │  • validation.js (input validation)                      │  │
│  │  • rentabilityClassifier.js (threshold logic)            │  │
│  │  • formatters.js (output normalization)                  │  │
│  └──────────────────────────────────────────────────────────┘  │
│                        │                                        │
│  ┌──────────────────────▼──────────────────────────────────┐  │
│  │ Integration Layer                                        │  │
│  │  • dynamodbClient.js (DynamoDB operations)               │  │
│  │  • bedrockClient.js (Bedrock API calls)                  │  │
│  │  • errorHandler.js (error logging)                       │  │
│  │  • envConfig.js (environment variables)                  │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                  │
└──────┬────────────────────────────────────────────────────────┘
       │
       ├─────────────────┬────────────────────┬──────────────────┐
       │                 │                    │                  │
       ▼                 ▼                    ▼                  ▼
   ┌────────┐      ┌──────────┐      ┌──────────────┐      ┌──────┐
   │DynamoDB│      │ Bedrock  │      │CloudWatch    │      │ Logs │
   │        │      │ (Claude) │      │              │      │      │
   │Products│      │          │      │• Metrics     │      │Event │
   │Scenarios│     │• Interpret│     │• Errors      │      │logs  │
   │        │      │• Explain  │      │• Traces      │      │      │
   └────────┘      └──────────┘      └──────────────┘      └──────┘
```

### Data Flow

#### Scenario 1: Discount Simulation (Deterministic)

```
User Input: "What if I apply a 20% discount?"
    │
    ▼
Frontend: Extract product ID, discount amount
    │ HTTPS POST /api/scenario/simulate
    ▼
API Gateway: Route to Lambda
    │
    ▼
calculateMarginHandler:
  1. Extract productId, discountPercent from request
  2. Load product from DynamoDB
  3. Validate discount (0-100%)
  4. Call pricingEngine.calculateScenario()
  5. Classify result with rentabilityClassifier
  6. Return structured JSON
    │
    ▼
pricingEngine.calculateScenario():
  1. Apply discount to price: newPrice = price * (1 - discount/100)
  2. Recalculate commission with new price
  3. Calculate profit and margin
  4. Return scenario object
    │
    ▼
Frontend: Receive JSON result
    │
    ▼
Display: Comparison table (base vs. scenario)
         Classification badge (profitable/caution/unprofitable)
         Delta visualization
```

#### Scenario 2: Natural Language Query (AI + Deterministic)

```
User Input: "What if I do a 2x1 promotion on the medium coffee?"
    │
    ▼
Frontend: Send raw query to Lambda
    │ HTTPS POST /api/scenario/interpret
    ▼
interpretScenarioHandler:
  1. Extract query text
  2. Call bedrockClient.interpretQuery()
  3. Parse structured intent (product ID, type, params)
  4. Validate intent against allowed operations
  5. If valid, call calculateMarginHandler with structured params
  6. Return result with interpretation metadata
    │
    ▼
bedrockClient.interpretQuery():
  Sends to Bedrock with system prompt:
  "You are a financial interpretation assistant. Convert user queries
   into structured JSON for a pricing simulator. Never invent numbers.
   Extract only: productId, intent, discountPercent, promotionType,
   targetMarginPercent, etc. If unsure, ask for clarification."
    │
    ▼
Bedrock (Claude) Response:
  {
    "intent": "simulate_promotion_2x1",
    "productId": "cafe_mediano",
    "promotionType": "2x1",
    "confidence": 0.95,
    "requiresConfirmation": false
  }
    │
    ▼
pricingEngine.simulate2x1Promotion():
  1. Load product details
  2. Calculate: 2 units delivered for 1 unit's price
  3. Revenue per operation = price (1 unit only)
  4. Cost per operation = cost * 2
  5. Profit per operation = revenue - cost
  6. Margin per operation = (profit / revenue) * 100
  7. Return scenario object
    │
    ▼
Frontend: Display promotion comparison
         "Selling 2 for the price of 1..."
         "Profit per promotion: -50%"
         "Recommendation: Consider."
```

#### Scenario 3: Result Explanation (AI-Generated)

```
Calculated Result:
  {
    "base": { "price": 2500, "cost": 1350, "profit": 1150, "margin": 46% },
    "scenario": { "price": 1500, "cost": 1350, "profit": 150, "margin": 10% },
    "delta": { "profitPerUnit": -1000, "marginPoints": -36 }
  }
    │
    ▼
explainResultHandler:
  1. Load result JSON
  2. Format for readability
  3. Call bedrockClient.explainResult()
  4. Return explanation
    │
    ▼
bedrockClient.explainResult():
  Sends to Bedrock with system prompt and result data:
  "Explain this pricing simulation in everyday language.
   Be concise. Never modify the numbers. Recommend based on margins.
   Safe margin: ≥40%, Caution: 20-39%, Unprofitable: <20%."
    │
    ▼
Bedrock Response:
  "With a 40% discount, your profit drops to just 150 ARS per unit.
   That's a 36-point margin drop. While still profitable, it's risky.
   You'd need to sell 7x more units to maintain the same total profit."
    │
    ▼
Frontend: Display explanation + recommendation
```

---

## Components and Interfaces

### Lambda Functions

#### 1. `listProductsHandler`

**Purpose**: Fetch the product catalog.

**Endpoint**: `POST /api/products/list`

**Request**:
```json
{
  "filter": "all" | "demo" | "custom"
}
```

**Response**:
```json
{
  "products": [
    {
      "productId": "cafe_mediano",
      "name": "Café Mediano",
      "price": 2500,
      "costInsumos": 800,
      "costEmpaque": 150,
      "costOperativo": 400,
      "commissionPercent": 0,
      "commissionFixed": 0,
      "currency": "ARS",
      "baseMargin": 46
    }
  ],
  "count": 3
}
```

**Logic**:
1. Query DynamoDB table `Products`
2. Apply filter if provided
3. Pre-calculate base margin for display
4. Return sorted by name

**Error Handling**:
- DynamoDB timeout: Return cached demo products
- Empty result: Return demo products by default

---

#### 2. `createProductHandler`

**Purpose**: Add a test product to the catalog.

**Endpoint**: `POST /api/products/create`

**Request**:
```json
{
  "name": "Espresso Doble",
  "price": 1800,
  "costInsumos": 600,
  "costEmpaque": 100,
  "costOperativo": 300,
  "commissionPercent": 2.5,
  "commissionFixed": 0,
  "currency": "ARS"
}
```

**Response**:
```json
{
  "productId": "espresso_doble_12345",
  "product": { /* as above */ },
  "created": true,
  "timestamp": "2024-01-15T10:30:00Z"
}
```

**Validation** (via `validation.js`):
- Price > 0
- Costs ≥ 0
- Commission percent: 0-15%
- Commission fixed: 0-10000
- Name: 1-100 characters

**Error Handling**:
- Validation failure: Return 400 with field-level errors
- DynamoDB failure: Return 503 with retry message

---

#### 3. `calculateMarginHandler`

**Purpose**: Calculate margin for a product with optional scenario parameters.

**Endpoint**: `POST /api/margin/calculate`

**Request**:
```json
{
  "productId": "cafe_mediano",
  "discountPercent": 20,
  "targetMarginPercent": null,
  "quantity": 1,
  "promotionType": "simple_discount"
}
```

**Response**:
```json
{
  "base": {
    "price": 2500,
    "costBase": 1350,
    "commissionPercentage": 0,
    "commissionFixed": 0,
    "costTotal": 1350,
    "profit": 1150,
    "marginPercent": 46,
    "formulaUsed": "profit / price * 100"
  },
  "scenario": {
    "price": 2000,
    "costBase": 1350,
    "commissionPercentage": 0,
    "commissionFixed": 0,
    "costTotal": 1350,
    "profit": 650,
    "marginPercent": 32.5
  },
  "delta": {
    "priceChange": -500,
    "costChange": 0,
    "profitPerUnit": -500,
    "marginPointsChange": -13.5,
    "profitChangePercent": -43.5
  },
  "classification": "profitable_reduced_margin",
  "thresholdsUsed": {
    "safe": 40,
    "caution": 20
  },
  "formulaVersion": "1.0",
  "timestamp": "2024-01-15T10:30:00Z"
}
```

**Core Logic** (from `pricingEngine.js`):

```pseudocode
function calculateMargin(product, scenario) {
  // Base scenario (current pricing)
  base = {
    price: product.price,
    costBase: product.costInsumos + product.costEmpaque + product.costOperativo,
    commissionPercent: calculateCommissionPercent(product.price, product.commissionPercent),
    commissionFixed: product.commissionFixed,
    costTotal: costBase + commissionPercent + commissionFixed,
    profit: price - costTotal,
    marginPercent: (profit / price) * 100
  }
  
  // Scenario (after modifications)
  scenario = {
    price: applyDiscount(product.price, scenario.discountPercent),
    // cost base unchanged for simple discount
    costBase: product.costInsumos + product.costEmpaque + product.costOperativo,
    commissionPercent: calculateCommissionPercent(scenario.price, product.commissionPercent),
    commissionFixed: product.commissionFixed,
    costTotal: costBase + commissionPercent + commissionFixed,
    profit: scenario.price - costTotal,
    marginPercent: (profit / scenario.price) * 100
  }
  
  delta = {
    priceChange: scenario.price - base.price,
    costChange: scenario.costTotal - base.costTotal,
    profitPerUnit: scenario.profit - base.profit,
    marginPointsChange: scenario.marginPercent - base.marginPercent,
    profitChangePercent: (delta.profitPerUnit / base.profit) * 100
  }
  
  classification = classifyRentability(scenario.marginPercent)
  
  return { base, scenario, delta, classification }
}

function calculateCommissionPercent(price, percentRate) {
  return price * (percentRate / 100)
}

function applyDiscount(price, discountPercent) {
  validatedDiscount = validate(discountPercent, 0, 100)
  return price * (1 - validatedDiscount / 100)
}
```

**Validation**:
- Product exists in DynamoDB
- Discount percent: 0-100
- Quantity: 1-1000
- Promotion type: enum of allowed types

**Error Handling**:
- Product not found: 404 with helpful message
- Invalid discount: 400 with range message
- Calculation overflow: 400 with explanation

---

#### 4. `simulatePromotionHandler`

**Purpose**: Calculate scenarios for 2x1, combos, or commission changes.

**Endpoint**: `POST /api/scenario/simulate`

**Request for 2x1**:
```json
{
  "productId": "cafe_mediano",
  "promotionType": "2x1",
  "quantity": 2
}
```

**Request for Combo**:
```json
{
  "productIds": ["cafe_mediano", "medialuna"],
  "promotionType": "combo",
  "comboPrice": 3200
}
```

**Response** (2x1):
```json
{
  "promotion": {
    "type": "2x1",
    "unitsDelivered": 2,
    "unitsCharged": 1
  },
  "baseMetrics": {
    "revenuePerUnit": 2500,
    "costPerUnit": 1350,
    "profitPerUnit": 1150,
    "marginPercent": 46
  },
  "promotionMetrics": {
    "revenuePerOperation": 2500,
    "costPerOperation": 2700,
    "profitPerOperation": -200,
    "marginPerOperation": -8,
    "profitPerUnit": -100,
    "marginPerUnit": -4
  },
  "delta": {
    "profitChangePerOperation": -1350,
    "profitChangePerUnit": -1250,
    "marginPointsChange": -50
  },
  "classification": "unprofitable",
  "recommendation": "This promotion creates a loss. Consider a smaller discount or higher selling price.",
  "breakEvenAnalysis": {
    "breakEvenPrice": 3200,
    "minimumSafePrice": 3700,
    "note": "To maintain 40% margin on 2x1, charge at least 3700 ARS"
  }
}
```

**Core Logic** (2x1 Promotion):

```pseudocode
function simulate2x1Promotion(product) {
  baseMetrics = calculateMargin(product, {}).base
  
  // Revenue: customer pays for 1 unit only
  revenuePerOperation = product.price
  
  // Cost: 2 units must be provided
  costBase2x = (product.costInsumos + product.costEmpaque + product.costOperativo) * 2
  
  // Commission on the single price charged (not doubled)
  commissionPercentage = product.commissionPercent * revenuePerOperation / 100
  commissionFixed = product.commissionFixed
  
  costPerOperation = costBase2x + commissionPercentage + commissionFixed
  
  profitPerOperation = revenuePerOperation - costPerOperation
  marginPerOperation = (profitPerOperation / revenuePerOperation) * 100
  
  // Per-unit average
  profitPerUnit = profitPerOperation / 2
  marginPerUnit = (profitPerUnit / (revenuePerOperation / 2)) * 100
  
  delta = {
    profitChangePerOperation: profitPerOperation - baseMetrics.profit,
    profitChangePerUnit: profitPerUnit - baseMetrics.profit,
    marginPointsChange: marginPerOperation - baseMetrics.marginPercent
  }
  
  return { promotion, baseMetrics, promotionMetrics, delta, classification }
}

function calculateBreakEven(product, targetMargin, unitsDelivered = 1, unitsCharged = 1) {
  // Minimum revenue to maintain target margin for unitsDelivered
  costBase = (product.costInsumos + product.costEmpaque + product.costOperativo) * unitsDelivered
  commissionFixed = product.commissionFixed
  
  // Solve: (revenue - cost - commission) / revenue = targetMargin / 100
  // revenue * (1 - targetMargin/100) = cost + commission
  // revenue = (cost + commission) / (1 - targetMargin/100)
  
  // For this we need to iterate because commission depends on revenue
  revenue = costBase + commissionFixed
  for i = 1 to 10 iterations:
    commissionPercent = revenue * product.commissionPercent / 100
    totalCost = costBase + commissionPercent + commissionFixed
    revenue = totalCost / (1 - targetMargin / 100)
  
  // Price per unit charged
  pricePerCharge = revenue / unitsCharged
  
  return pricePerCharge
}
```

**Error Handling**:
- Unprofitable promotion: Return with negative margin and warning
- Division by zero (edge case): Handled with MIN_PRICE check
- Combo product not found: 400 with specific product ID

---

#### 5. `interpretScenarioHandler`

**Purpose**: Convert natural language query to structured parameters, then call calculate handlers.

**Endpoint**: `POST /api/scenario/interpret`

**Request**:
```json
{
  "query": "What if I do a 20% discount on the medium coffee?",
  "context": {
    "lastProductId": "cafe_mediano"
  }
}
```

**Response**:
```json
{
  "interpretation": {
    "intent": "simulate_discount",
    "productId": "cafe_mediano",
    "discountPercent": 20,
    "confidence": 0.95,
    "clarificationNeeded": false
  },
  "result": {
    /* full calculateMargin response */
  },
  "explanation": "With a 20% discount, your profit drops from 1150 to 920 ARS..."
}
```

**Logic**:
1. Extract query text
2. Call `bedrockClient.interpretQuery()` with system prompt
3. Validate Bedrock response schema
4. If confidence < 0.8 or required fields missing: return clarification request
5. Call appropriate calculation handler with interpreted parameters
6. Return both interpretation and result

**System Prompt for Bedrock**:
```
You are a financial scenario interpreter for a pricing simulator.

Convert user queries into structured JSON.
Never invent numbers. Extract only what the user states.
If the product is ambiguous, include the most likely product ID and ask for confirmation.

Output format:
{
  "intent": "simulate_discount" | "simulate_promotion_2x1" | "find_target_price" | ...,
  "productId": "string or null",
  "discountPercent": number or null,
  "targetMarginPercent": number or null,
  "promotionType": string or null,
  "confidence": 0.0 to 1.0,
  "clarificationNeeded": boolean,
  "clarificationMessage": "string if clarificationNeeded is true"
}

Examples:
Input: "What if I do a 20% discount on the medium coffee?"
Output: { "intent": "simulate_discount", "productId": "cafe_mediano", "discountPercent": 20, "confidence": 0.95, "clarificationNeeded": false }

Input: "Make me 40% profit"
Output: { "intent": "find_target_price", "productId": null, "targetMarginPercent": 40, "confidence": 0.7, "clarificationNeeded": true, "clarificationMessage": "Which product?" }

Input: "2x1 on espresso"
Output: { "intent": "simulate_promotion_2x1", "productId": "espresso", "confidence": 0.85, "clarificationNeeded": false }
```

**Validation** (from `validation.js`):
- Intent is in allowed list: `["simulate_discount", "simulate_promotion_2x1", "find_target_price", "simulate_commission_change", "compare_scenarios"]`
- Confidence ≥ 0.0 and ≤ 1.0
- If intent requires productId: productId not null and exists in DynamoDB
- If discountPercent: 0 ≤ discountPercent ≤ 100
- If targetMarginPercent: 0 ≤ targetMarginPercent ≤ 100

**Error Handling**:
- Bedrock timeout (>10s): Return 503 with fallback form URL
- Bedrock parsing error: Return 400 with error details
- Ambiguous query: Return 400 with clarification request and product list
- Product not found: Return 404 with available products

---

#### 6. `explainResultHandler`

**Purpose**: Generate a natural language explanation of a calculated result.

**Endpoint**: `POST /api/result/explain`

**Request**:
```json
{
  "result": {
    /* full calculateMargin response */
  },
  "tone": "professional" | "casual",
  "language": "es" | "en"
}
```

**Response**:
```json
{
  "explanation": "Con un descuento del 20%, tu ganancia cae de 1150 a 920 ARS por unidad...",
  "recommendation": "⚠ Rentable pero con margen reducido. Considera vender 10% más de volumen para compensar.",
  "keyMetrics": [
    { "label": "Ganancia por unidad", "current": "920 ARS", "change": "-230 ARS" },
    { "label": "Margen", "current": "32.5%", "change": "-13.5pp" }
  ]
}
```

**System Prompt for Bedrock**:
```
You are a financial advisor who explains pricing simulations in everyday language.

Your task: Explain the scenario and provide a recommendation based on ONLY the numbers provided.

Rules:
1. Never modify the numbers provided. Use them exactly as given.
2. Explain the scenario in 1-2 sentences.
3. Identify if the scenario is profitable, reduced margin, or unprofitable.
4. Provide a one-sentence recommendation based on the classification.
5. Be encouraging but honest about risks.
6. Use the currency provided (usually ARS for demos).
7. Keep explanations concise (max 50 words).

Thresholds:
- Profitable (safe): margin ≥ 40%
- Profitable (caution): 20% ≤ margin < 40%
- Unprofitable: margin < 20%

Input (JSON):
{
  "base": { price, profit, margin },
  "scenario": { price, profit, margin },
  "delta": { profitPerUnit, marginPoints }
}

Example:
Input: { "base": { "profit": 1150, "margin": 46 }, "scenario": { "profit": 650, "margin": 32.5 }, "delta": { "profitPerUnit": -500, "marginPoints": -13.5 } }
Output: "Con 20% de descuento, ganas 650 ARS por café en lugar de 1150. Tu margen cae a 32.5%. ⚠ Rentable pero ten cuidado: necesitarías vender 46% más para ganar lo mismo."

Recommendation logic:
- If margin >= 40%: "✓ Excelente. Adelante con esta estrategia."
- If 20% <= margin < 40%: "⚠ Rentable pero con margen reducido. Aumenta volumen o reconsidera."
- If margin < 20%: "✗ No recomendado. Esta promoción crea pérdidas o márgenes muy bajos."
```

**Error Handling**:
- Bedrock timeout: Return 503 with pre-made explanation from classification
- Invalid result schema: Return 400 with schema validation error
- Empty explanation: Return 500 with error log

---

### Frontend Architecture

#### File Structure

```
frontend/
├── src/
│   ├── index.html              # Main page, semantic HTML5
│   ├── css/
│   │   ├── main.css            # Component styles
│   │   ├── accessibility.css   # WCAG compliance (focus, contrast)
│   │   └── variables.css       # Design tokens (colors, fonts, spacing)
│   ├── js/
│   │   ├── app.js              # Main application logic
│   │   ├── api.js              # Fetch wrapper, error handling
│   │   ├── ui.js               # DOM manipulation, rendering
│   │   ├── formatter.js        # Currency, number formatting
│   │   └── accessibility.js    # ARIA utilities, focus management
│   └── data/
│       └── products.json       # Fallback demo data (embedded)
└── tests/
    ├── ui.test.js
    ├── formatter.test.js
    └── api.test.js
```

#### Key Components

**1. Product Selector**
```html
<fieldset>
  <legend>Selecciona un producto</legend>
  <div id="product-list" role="group">
    <!-- Options rendered here -->
  </div>
  <button id="btn-add-product">Agregar producto custom</button>
</fieldset>
```

**2. Scenario Input**
```html
<fieldset>
  <legend>Simula un escenario</legend>
  <div>
    <label for="query-input">Tu pregunta:</label>
    <input id="query-input" type="text" placeholder="Ej: ¿Qué pasa con 20% de descuento?">
    <button id="btn-submit-query">Enviar</button>
  </div>
  <div id="form-fallback" aria-live="polite" hidden>
    <!-- Form controls if Bedrock unavailable -->
  </div>
</fieldset>
```

**3. Results Display**
```html
<section id="results" aria-live="assertive" aria-atomic="true" hidden>
  <h2>Resultados</h2>
  
  <div id="classification-badge" role="status">
    <!-- Badge: Rentable / Margen Reducido / No Rentable -->
  </div>
  
  <table id="comparison-table" role="grid">
    <thead>
      <tr>
        <th>Métrica</th>
        <th>Actual</th>
        <th>Escenario</th>
        <th>Cambio</th>
      </tr>
    </thead>
    <tbody>
      <!-- Rendered dynamically -->
    </tbody>
  </table>
  
  <div id="explanation" role="region" aria-label="Explicación de resultado">
    <!-- Bedrock explanation -->
  </div>
</section>
```

#### JavaScript Architecture

**app.js** (Main orchestration):
```javascript
class MarginWiseApp {
  constructor() {
    this.currentProduct = null;
    this.currentResult = null;
    this.apiClient = new APIClient(config.API_BASE_URL);
    this.uiController = new UIController();
    this.init();
  }
  
  async init() {
    // Load products on page load
    await this.loadProducts();
    this.attachEventListeners();
  }
  
  async loadProducts() {
    try {
      const response = await this.apiClient.listProducts();
      this.products = response.products;
      this.uiController.renderProductSelector(this.products);
    } catch (error) {
      this.uiController.showError('Failed to load products');
      this.uiController.renderFallbackProducts();
    }
  }
  
  async handleScenarioQuery(query) {
    try {
      this.uiController.showLoading();
      
      const response = await this.apiClient.interpretScenario(query);
      
      if (response.interpretation.clarificationNeeded) {
        this.uiController.showClarificationRequest(response.interpretation);
        return;
      }
      
      this.currentResult = response.result;
      
      // Always show calculation result
      this.uiController.renderResults(response.result);
      
      // Add explanation if available
      if (response.explanation) {
        this.uiController.renderExplanation(response.explanation);
      }
    } catch (error) {
      if (error.code === 'BEDROCK_UNAVAILABLE') {
        this.uiController.showFormFallback();
      } else {
        this.uiController.showError(error.message);
      }
    }
  }
}

// Initialize on page load
document.addEventListener('DOMContentLoaded', () => {
  window.app = new MarginWiseApp();
});
```

**api.js** (API client with error handling):
```javascript
class APIClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
  }
  
  async listProducts() {
    return this.request('POST', '/api/products/list', {});
  }
  
  async interpretScenario(query) {
    return this.request('POST', '/api/scenario/interpret', { query });
  }
  
  async calculateMargin(productId, params) {
    return this.request('POST', '/api/margin/calculate', {
      productId,
      ...params
    });
  }
  
  async request(method, path, body) {
    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-Request-ID': this.generateRequestId()
        },
        body: JSON.stringify(body)
      });
      
      if (!response.ok) {
        const error = await response.json();
        throw this.mapError(response.status, error);
      }
      
      return await response.json();
    } catch (error) {
      if (error.name === 'TypeError') {
        throw new APIError('NETWORK_ERROR', 'No connection. Check your internet.');
      }
      throw error;
    }
  }
  
  mapError(status, error) {
    if (status === 503 && error.code === 'BEDROCK_UNAVAILABLE') {
      return new APIError('BEDROCK_UNAVAILABLE', 'AI unavailable. Use form below.');
    }
    if (status === 400) {
      return new ValidationError(error.message, error.details);
    }
    return new APIError('UNKNOWN', 'Unexpected error. Try again.');
  }
  
  generateRequestId() {
    return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }
}

class APIError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
```

**ui.js** (DOM rendering):
```javascript
class UIController {
  renderResults(result) {
    // Clear previous results
    document.getElementById('results').innerHTML = '';
    
    // Render classification badge
    const badge = this.createClassificationBadge(result.classification);
    document.getElementById('classification-badge').appendChild(badge);
    
    // Render comparison table
    const table = this.createComparisonTable(result);
    document.getElementById('results').appendChild(table);
    
    // Show results section
    document.getElementById('results').removeAttribute('hidden');
    this.focusResults();
  }
  
  createComparisonTable(result) {
    const { base, scenario, delta } = result;
    
    const rows = [
      ['Precio', this.formatCurrency(base.price), this.formatCurrency(scenario.price), this.formatDelta(delta.priceChange)],
      ['Costo', this.formatCurrency(base.costTotal), this.formatCurrency(scenario.costTotal), this.formatDelta(delta.costChange)],
      ['Ganancia', this.formatCurrency(base.profit), this.formatCurrency(scenario.profit), this.formatDelta(delta.profitPerUnit)],
      ['Margen', this.formatPercent(base.marginPercent), this.formatPercent(scenario.marginPercent), this.formatMarginDelta(delta.marginPointsChange)]
    ];
    
    return this.createTable(rows, 'Comparación de escenarios');
  }
  
  createClassificationBadge(classification) {
    const badge = document.createElement('div');
    badge.className = `badge badge--${classification}`;
    badge.setAttribute('role', 'status');
    
    const labels = {
      profitable: { icon: '✓', text: 'Rentable', color: 'green' },
      profitable_reduced_margin: { icon: '⚠', text: 'Rentable (Margen Reducido)', color: 'orange' },
      unprofitable: { icon: '✗', text: 'No Rentable', color: 'red' }
    };
    
    const info = labels[classification] || labels.profitable;
    badge.innerHTML = `${info.icon} ${info.text}`;
    badge.style.borderLeft = `4px solid ${info.color}`;
    
    return badge;
  }
  
  renderExplanation(explanation) {
    const section = document.getElementById('explanation');
    section.innerHTML = `
      <h3>Explicación</h3>
      <p>${this.escapeHtml(explanation)}</p>
    `;
    section.removeAttribute('hidden');
  }
  
  showFormFallback() {
    const fallback = document.getElementById('form-fallback');
    fallback.innerHTML = `
      <fieldset>
        <legend>Simulador (Modo Manual)</legend>
        <label for="discount-input">Descuento %:</label>
        <input id="discount-input" type="number" min="0" max="100" value="0">
        <button onclick="app.handleManualSimulation()">Calcular</button>
      </fieldset>
    `;
    fallback.removeAttribute('hidden');
  }
  
  escapeHtml(text) {
    const map = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;'
    };
    return text.replace(/[&<>"']/g, (m) => map[m]);
  }
}
```

**formatter.js** (Currency and number formatting):
```javascript
class Formatter {
  static formatCurrency(value, currency = 'ARS') {
    const formatted = new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(value);
    
    return formatted;
  }
  
  static formatPercent(value) {
    return `${value.toFixed(1)}%`;
  }
  
  static formatDelta(value) {
    const formatted = Formatter.formatCurrency(value);
    const sign = value >= 0 ? '+' : '';
    const color = value >= 0 ? 'green' : 'red';
    
    return `<span style="color: ${color}">${sign}${formatted}</span>`;
  }
}
```

---

## Data Models and JSON Schemas

### Product Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "Product",
  "type": "object",
  "properties": {
    "productId": {
      "type": "string",
      "pattern": "^[a-z0-9_]+$",
      "maxLength": 50,
      "description": "Unique product identifier (lowercase, no spaces)"
    },
    "name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100,
      "description": "Product name (user-facing)"
    },
    "price": {
      "type": "number",
      "minimum": 0.01,
      "maximum": 999999,
      "description": "Current selling price (in currency units)"
    },
    "costInsumos": {
      "type": "number",
      "minimum": 0,
      "description": "Cost of materials/ingredients per unit"
    },
    "costEmpaque": {
      "type": "number",
      "minimum": 0,
      "description": "Packaging cost per unit"
    },
    "costOperativo": {
      "type": "number",
      "minimum": 0,
      "description": "Allocated operational cost per unit (labor, utilities, rent)"
    },
    "commissionPercent": {
      "type": "number",
      "minimum": 0,
      "maximum": 100,
      "description": "Percentage commission on selling price"
    },
    "commissionFixed": {
      "type": "number",
      "minimum": 0,
      "description": "Fixed commission per unit (payment processor, etc.)"
    },
    "currency": {
      "type": "string",
      "enum": ["ARS", "USD", "EUR"],
      "default": "ARS",
      "description": "Currency code"
    },
    "createdAt": {
      "type": "string",
      "format": "date-time",
      "description": "ISO 8601 timestamp"
    },
    "updatedAt": {
      "type": "string",
      "format": "date-time"
    }
  },
  "required": [
    "productId",
    "name",
    "price",
    "costInsumos",
    "costEmpaque",
    "costOperativo",
    "currency"
  ],
  "additionalProperties": false
}
```

### Scenario Interpretation Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "ScenarioInterpretation",
  "type": "object",
  "properties": {
    "intent": {
      "type": "string",
      "enum": [
        "simulate_discount",
        "simulate_promotion_2x1",
        "simulate_combo",
        "find_target_price",
        "simulate_commission_change",
        "compare_scenarios"
      ],
      "description": "Type of scenario to simulate"
    },
    "productId": {
      "type": ["string", "null"],
      "description": "Target product ID, or null if multi-product"
    },
    "productIds": {
      "type": ["array", "null"],
      "items": { "type": "string" },
      "description": "For combos, list of product IDs"
    },
    "discountPercent": {
      "type": ["number", "null"],
      "minimum": 0,
      "maximum": 100
    },
    "promotionType": {
      "type": ["string", "null"],
      "enum": ["simple_discount", "2x1", "combo", "commission_change", null]
    },
    "targetMarginPercent": {
      "type": ["number", "null"],
      "minimum": 0,
      "maximum": 100,
      "description": "For find_target_price intent"
    },
    "confidence": {
      "type": "number",
      "minimum": 0,
      "maximum": 1,
      "description": "Bedrock confidence in this interpretation (0.0 to 1.0)"
    },
    "clarificationNeeded": {
      "type": "boolean",
      "description": "True if more information is needed"
    },
    "clarificationMessage": {
      "type": "string",
      "description": "If clarificationNeeded, what to ask the user"
    }
  },
  "required": [
    "intent",
    "confidence",
    "clarificationNeeded"
  ],
  "additionalProperties": false
}
```

### Margin Calculation Result Schema

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "MarginCalculationResult",
  "type": "object",
  "properties": {
    "base": {
      "type": "object",
      "properties": {
        "price": { "type": "number", "description": "Current selling price" },
        "costBase": { "type": "number", "description": "costInsumos + costEmpaque + costOperativo" },
        "commissionPercentage": { "type": "number", "description": "Calculated commission from percentage rate" },
        "commissionFixed": { "type": "number" },
        "costTotal": { "type": "number", "description": "costBase + commissionPercentage + commissionFixed" },
        "profit": { "type": "number", "description": "price - costTotal" },
        "marginPercent": { "type": "number", "description": "(profit / price) * 100" },
        "formulaUsed": { "type": "string" }
      },
      "required": ["price", "costTotal", "profit", "marginPercent"]
    },
    "scenario": {
      "type": "object",
      "properties": {
        "price": { "type": "number" },
        "costBase": { "type": "number" },
        "commissionPercentage": { "type": "number" },
        "commissionFixed": { "type": "number" },
        "costTotal": { "type": "number" },
        "profit": { "type": "number" },
        "marginPercent": { "type": "number" }
      },
      "required": ["price", "costTotal", "profit", "marginPercent"]
    },
    "delta": {
      "type": "object",
      "properties": {
        "priceChange": { "type": "number", "description": "scenario.price - base.price" },
        "costChange": { "type": "number", "description": "scenario.costTotal - base.costTotal" },
        "profitPerUnit": { "type": "number", "description": "scenario.profit - base.profit" },
        "marginPointsChange": { "type": "number", "description": "scenario.margin - base.margin (percentage points)" },
        "profitChangePercent": { "type": "number", "description": "(profitPerUnit / base.profit) * 100" }
      },
      "required": ["profitPerUnit", "marginPointsChange"]
    },
    "classification": {
      "type": "string",
      "enum": ["profitable", "profitable_reduced_margin", "unprofitable"]
    },
    "thresholdsUsed": {
      "type": "object",
      "properties": {
        "safe": { "type": "number", "description": "Margin >= this is 'profitable'" },
        "caution": { "type": "number", "description": "Margin between this and safe is 'reduced_margin'" }
      }
    },
    "formulaVersion": {
      "type": "string",
      "description": "Version of pricing formula used (for compatibility)"
    },
    "timestamp": {
      "type": "string",
      "format": "date-time"
    }
  },
  "required": ["base", "scenario", "delta", "classification", "formulaVersion"]
}
```

---

## Pricing Engine Algorithms

### Core Pricing Formula

**Definition**: Calculate profit and margin for a product given costs, commissions, and price.

**Inputs**:
- `price`: Selling price (ARS)
- `costInsumos`: Material/ingredient cost
- `costEmpaque`: Packaging cost
- `costOperativo`: Allocated operational cost
- `commissionPercent`: Percentage commission on selling price
- `commissionFixed`: Fixed commission per unit

**Algorithm**:

```pseudocode
function calculateMargin(product, scenarioParams = {}) {
  // Use scenario price if provided, else use base price
  scenarioPrice = scenarioParams.price || product.price
  
  // Cost base is constant regardless of price
  costBase = product.costInsumos + product.costEmpaque + product.costOperativo
  
  // Commission calculations
  commissionPercentageAmount = scenarioPrice * (product.commissionPercent / 100)
  commissionFixedAmount = product.commissionFixed
  
  totalCost = costBase + commissionPercentageAmount + commissionFixedAmount
  profit = scenarioPrice - totalCost
  
  // Margin percentage: (profit / revenue) * 100
  marginPercent = (profit / scenarioPrice) * 100
  
  // Clamp unrealistic values
  if marginPercent < -100:
    marginPercent = -100
  if marginPercent > 1000:  // Sanity check for data errors
    return ERROR
  
  return {
    price: scenarioPrice,
    costBase: costBase,
    commission: commissionPercentageAmount + commissionFixedAmount,
    totalCost: totalCost,
    profit: profit,
    marginPercent: marginPercent
  }
}
```

**Complexity**: O(1)
**Precision**: Fixed-point arithmetic (round to 2 decimal places for display)
**Edge Cases**:
- Price = 0: Return error (division by zero)
- Negative inputs: Reject at validation layer
- Very large margins (>1000%): Likely data error, flag for review

### Discount Simulation

**Definition**: Apply a percentage discount to the price and recalculate margin.

**Inputs**:
- `basePrice`: Original price
- `discountPercent`: Discount as percentage (0-100)

**Algorithm**:

```pseudocode
function applyDiscount(basePrice, discountPercent) {
  if discountPercent < 0 or discountPercent > 100:
    return ERROR("Discount must be 0-100%")
  
  discountedPrice = basePrice * (1 - discountPercent / 100)
  
  if discountedPrice < 0:
    return ERROR("Price cannot be negative")
  
  return discountedPrice
}

function simulateDiscount(product, discountPercent) {
  discountedPrice = applyDiscount(product.price, discountPercent)
  
  baseSituation = calculateMargin(product, {})
  scenarioSituation = calculateMargin(product, { price: discountedPrice })
  
  delta = {
    priceChange: discountedPrice - product.price,
    costChange: 0,  // Cost base unchanged
    profitPerUnit: scenarioSituation.profit - baseSituation.profit,
    marginPointsChange: scenarioSituation.marginPercent - baseSituation.marginPercent,
    profitChangePercent: (delta.profitPerUnit / baseSituation.profit) * 100
  }
  
  return {
    base: baseSituation,
    scenario: scenarioSituation,
    delta: delta,
    classification: classifyRentability(scenarioSituation.marginPercent)
  }
}
```

### 2x1 Promotion Simulation

**Definition**: Customer receives 2 units for the price of 1; recalculate profit per operation and per unit.

**Inputs**:
- `product`: Product details
- `unitsDelivered`: 2 (fixed for 2x1)
- `unitsCharged`: 1 (fixed for 2x1)

**Algorithm**:

```pseudocode
function simulate2x1Promotion(product) {
  // Baseline metrics
  baseSituation = calculateMargin(product, {})
  
  // For a 2x1 promotion:
  // Revenue: customer pays for 1 unit only
  revenuePerOperation = product.price
  
  // Cost: 2 units must be provided
  costPerOperation = (product.costInsumos + product.costEmpaque + product.costOperativo) * 2
  
  // Commission: Calculated on the revenue actually charged (1 unit price)
  commissionPercent = revenuePerOperation * (product.commissionPercent / 100)
  commissionFixed = product.commissionFixed
  
  totalCostPerOperation = costPerOperation + commissionPercent + commissionFixed
  profitPerOperation = revenuePerOperation - totalCostPerOperation
  marginPerOperation = (profitPerOperation / revenuePerOperation) * 100
  
  // Per-unit average (over 2 units)
  profitPerUnit = profitPerOperation / 2
  
  // Margin per unit average
  revenuePerUnit = revenuePerOperation / 2
  marginPerUnit = (profitPerUnit / revenuePerUnit) * 100
  
  delta = {
    profitChangePerOperation: profitPerOperation - baseSituation.profit,
    profitChangePerUnit: profitPerUnit - baseSituation.profit,
    marginPointsChange: marginPerOperation - baseSituation.marginPercent
  }
  
  breakEvenPrice = calculateBreakEvenPrice(product, 40, unitsDelivered=2, unitsCharged=1)
  
  return {
    promotion: { type: "2x1", unitsDelivered: 2, unitsCharged: 1 },
    baseMetrics: baseSituation,
    promotionMetrics: {
      revenuePerOperation: revenuePerOperation,
      costPerOperation: totalCostPerOperation,
      profitPerOperation: profitPerOperation,
      marginPerOperation: marginPerOperation,
      profitPerUnit: profitPerUnit,
      marginPerUnit: marginPerUnit
    },
    delta: delta,
    classification: classifyRentability(marginPerOperation),
    breakEvenAnalysis: { breakEvenPrice: breakEvenPrice }
  }
}
```

### Break-Even Price Calculation

**Definition**: Find the minimum price to maintain a target margin.

**Inputs**:
- `product`: Product details
- `targetMarginPercent`: Desired margin (e.g., 40)
- `unitsDelivered`: Number of units delivered (default 1)
- `unitsCharged`: Number of units charged for (default 1)

**Algorithm**:

```pseudocode
function calculateBreakEvenPrice(product, targetMarginPercent, unitsDelivered=1, unitsCharged=1) {
  if targetMarginPercent < 0 or targetMarginPercent >= 100:
    return ERROR("Target margin must be 0-99%")
  
  // Total cost for all units delivered
  costBase = (product.costInsumos + product.costEmpaque + product.costOperativo) * unitsDelivered
  commissionFixed = product.commissionFixed * unitsCharged
  
  // Solve for price:
  // margin = (revenue - cost - commission) / revenue * 100
  // margin / 100 = (revenue - cost - commission) / revenue
  // revenue * (margin / 100) = revenue - cost - commission
  // revenue * (1 - margin / 100) = cost + commission
  // revenue = (cost + commission) / (1 - margin / 100)
  
  // But commission depends on revenue (percentage-based)
  // So we need an iterative approach
  
  targetMarginDecimal = targetMarginPercent / 100
  price = costBase + commissionFixed  // Initial estimate
  
  for iteration = 1 to 10:
    commissionPercent = price * (product.commissionPercent / 100) * unitsCharged
    totalCost = costBase + commissionPercent + commissionFixed
    price = totalCost / (1 - targetMarginDecimal)
    
    // Check convergence
    if abs(price - previousPrice) < 0.01:
      break
    previousPrice = price
  
  // Per-unit charged price
  pricePerUnit = price / unitsCharged
  
  return pricePerUnit
}
```

### Rentability Classification

**Definition**: Classify a scenario as profitable, reduced margin, or unprofitable.

**Inputs**:
- `marginPercent`: Calculated margin percentage
- `thresholds`: { safe: 40, caution: 20 } (configurable)

**Algorithm**:

```pseudocode
function classifyRentability(marginPercent, thresholds) {
  if marginPercent >= thresholds.safe:
    return "profitable"
  else if marginPercent >= thresholds.caution:
    return "profitable_reduced_margin"
  else:
    return "unprofitable"
}
```

**Classification Table**:

| Margin | Classification | Recommendation |
|--------|---|---|
| ≥ 40% | `profitable` | ✓ Go ahead |
| 20-39% | `profitable_reduced_margin` | ⚠ Caution: Increase volume or reconsider |
| < 20% | `unprofitable` | ✗ Not recommended |

---

## Bedrock Integration Pattern

### Overview

Bedrock (Claude 3) is used for:
1. **Intent Interpretation**: Convert natural language queries to structured parameters
2. **Result Explanation**: Generate human-readable explanations of calculated results

**Key Principle**: Bedrock never performs financial calculations. It only interprets input and explains output.

### Integration Architecture

```
┌─────────────────────────────────────────┐
│         Lambda Function                  │
├─────────────────────────────────────────┤
│                                         │
│  bedrockClient.interpretQuery()         │
│    1. Format user query                 │
│    2. Add system prompt + context       │
│    3. Send to Bedrock API               │
│    4. Parse JSON response               │
│    5. Validate schema                   │
│    6. Return structured intent          │
│                                         │
└─────────────────────────────────────────┘
            │
            │ invoke_model_with_text
            ▼
     ┌─────────────────┐
     │ Amazon Bedrock  │
     │ (Claude 3)      │
     └─────────────────┘
```

### Bedrock Client Implementation

```javascript
// bedrockClient.js

const AWS = require('aws-sdk');
const bedrock = new AWS.Bedrock({ region: process.env.AWS_REGION });

class BedrockClient {
  constructor(modelId = process.env.BEDROCK_MODEL_ID || 'claude-3-haiku') {
    this.modelId = modelId;
    this.maxRetries = 3;
    this.timeout = 30000; // 30 seconds
  }

  async interpretQuery(query, context = {}) {
    const systemPrompt = `
You are a financial scenario interpreter for a pricing simulator.

Your task: Convert user queries into structured JSON parameters.

RULES:
1. Never invent numbers. Extract only what the user states.
2. If a product is ambiguous, include the most likely ID and set clarificationNeeded=true.
3. Only use intent types in the allowed list.
4. Set confidence between 0 and 1 based on how sure you are.
5. Always respond with valid JSON only (no additional text).

Allowed intent types:
- "simulate_discount": Apply a percentage discount
- "simulate_promotion_2x1": Simulate a 2x1 promotion
- "simulate_combo": Combine multiple products
- "find_target_price": Find minimum price for target margin
- "simulate_commission_change": Change commission rates

Output format:
{
  "intent": "string",
  "productId": "string or null",
  "productIds": [array or null],
  "discountPercent": "number or null",
  "targetMarginPercent": "number or null",
  "promotionType": "string or null",
  "confidence": 0.0 to 1.0,
  "clarificationNeeded": true or false,
  "clarificationMessage": "string if clarificationNeeded=true, else null"
}

Available products: ${this.formatProductList(context.products)}

Examples:
"20% off on medium coffee" → { "intent": "simulate_discount", "productId": "cafe_mediano", "discountPercent": 20, "confidence": 0.98, "clarificationNeeded": false }
"Make me 40% profit" → { "intent": "find_target_price", "targetMarginPercent": 40, "clarificationNeeded": true, "clarificationMessage": "Which product?" }
    `;

    const userMessage = `Convert this query to parameters: "${query}"`;

    return this.callBedrock(systemPrompt, userMessage);
  }

  async explainResult(result, options = {}) {
    const tone = options.tone || 'professional';
    const language = options.language || 'es';

    const systemPrompt = `
You are a financial advisor explaining pricing simulations in everyday language.

Your task: Explain the scenario and provide a recommendation based ONLY on the numbers provided.

RULES:
1. Never modify the numbers. Use them exactly as given.
2. Explain the scenario in 1-2 sentences max.
3. Use these thresholds to classify:
   - Profitable (safe): margin ≥ 40%
   - Profitable (caution): 20% ≤ margin < 40%
   - Unprofitable: margin < 20%
4. Provide a one-sentence recommendation based on the classification.
5. Be encouraging but honest about risks.
6. Keep response under 50 words.
7. Use currency: ${options.currency || 'ARS'}
8. Language: ${language}
9. Tone: ${tone}

NEVER invent numbers or recommendations not based on the provided data.
Only respond with the explanation text (no JSON, no extra formatting).
    `;

    const resultSummary = `
Price: ${result.scenario.price}
Profit per unit: ${result.scenario.profit}
Margin: ${result.scenario.marginPercent}%
Change vs base: ${result.delta.profitPerUnit} (${result.delta.marginPointsChange} points)
    `;

    const userMessage = `Explain this result: ${resultSummary}`;

    const response = await this.callBedrock(systemPrompt, userMessage);
    return response; // Plain text explanation
  }

  async callBedrock(systemPrompt, userMessage) {
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      try {
        const params = {
          modelId: this.modelId,
          contentType: 'application/json',
          accept: 'application/json',
          body: JSON.stringify({
            anthropic_version: 'bedrock-2023-06-01',
            max_tokens: 500,
            system: systemPrompt,
            messages: [
              {
                role: 'user',
                content: userMessage
              }
            ]
          })
        };

        const startTime = Date.now();
        const response = await Promise.race([
          bedrock.invokeModel(params).promise(),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Bedrock timeout')), this.timeout)
          )
        ]);

        const duration = Date.now() - startTime;
        console.log(`[Bedrock] ${this.modelId} responded in ${duration}ms`);

        const body = JSON.parse(response.body.toString('utf-8'));
        const content = body.content[0].text;

        // If interpretQuery, parse JSON response
        if (systemPrompt.includes('Convert user queries')) {
          return JSON.parse(content);
        }
        // If explainResult, return plain text
        return content;
      } catch (error) {
        if (attempt === this.maxRetries - 1) {
          console.error('[Bedrock] Failed after retries:', error.message);
          throw new BedrockError('INVOKE_FAILED', error.message);
        }
        const delay = Math.pow(2, attempt) * 1000; // Exponential backoff
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  formatProductList(products) {
    if (!products || products.length === 0) return 'No products available';
    return products
      .map(p => `${p.productId} (${p.name})`)
      .join(', ');
  }
}

class BedrockError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

module.exports = { BedrockClient, BedrockError };
```

### Error Handling for Bedrock

```javascript
// In Lambda handler
try {
  const interpretation = await bedrockClient.interpretQuery(query, { products });
  
  // Validate schema
  validateInterpretationSchema(interpretation);
  
  // Proceed with calculation
  const result = await calculateMargin(interpretation);
  
  // Get explanation if available
  let explanation = null;
  try {
    explanation = await bedrockClient.explainResult(result);
  } catch (error) {
    // If explanation fails, still return calculation
    console.warn('[Warning] Explanation generation failed:', error.message);
    explanation = null;
  }
  
  return {
    statusCode: 200,
    body: JSON.stringify({
      interpretation,
      result,
      explanation
    })
  };
} catch (error) {
  if (error instanceof BedrockError || error.code === 'ThrottlingException') {
    return {
      statusCode: 503,
      body: JSON.stringify({
        error: 'AI service temporarily unavailable',
        code: 'BEDROCK_UNAVAILABLE',
        message: 'Please try again or use the form below'
      })
    };
  }
  
  // Other errors
  return {
    statusCode: 400,
    body: JSON.stringify({
      error: 'Invalid query',
      message: error.message
    })
  };
}
```

---

## DynamoDB Table Schemas

### Products Table

**Table Name**: `marginwise-products-mvp`

**Partition Key**: `productId` (String)

**Attributes**:

```
{
  "productId": "cafe_mediano" (PK),
  "name": "Café Mediano",
  "price": 2500,
  "costInsumos": 800,
  "costEmpaque": 150,
  "costOperativo": 400,
  "commissionPercent": 0,
  "commissionFixed": 0,
  "currency": "ARS",
  "createdBy": "demo-system",
  "createdAt": 1705326600000,  // Unix timestamp
  "updatedAt": 1705326600000,
  "baseMarginPercent": 46,  // Denormalized for quick display
  "isDemo": true,
  "ttl": null  // Optional: for cleanup of temporary products
}
```

**Indexes**:
- **GSI**: `isDemo-createdAt-index` (for listing demo products)
  - Partition Key: `isDemo`
  - Sort Key: `createdAt`
  - Projection: ALL

**Capacity**:
- **On-Demand** (MVP): Pay per request
- **Provisioned** (future): 10 RCU, 10 WCU (for predictable cost)

---

### Scenarios Table

**Table Name**: `marginwise-scenarios-mvp`

**Partition Key**: `scenarioId` (String)
**Sort Key**: `createdAt` (Number)

**Attributes**:

```
{
  "scenarioId": "scenario_cafe_mediano_20240115_001" (PK),
  "createdAt": 1705326600000 (SK),
  "productId": "cafe_mediano",
  "queryText": "What if I do a 20% discount?",
  "interpretation": {
    "intent": "simulate_discount",
    "discountPercent": 20,
    "confidence": 0.95
  },
  "result": {
    "base": { /* full calculation */ },
    "scenario": { /* full calculation */ },
    "delta": { /* deltas */ },
    "classification": "profitable_reduced_margin"
  },
  "explanation": "With a 20% discount...",
  "ttl": 1735689600  // 30 days from creation
}
```

**Indexes**: None (access by scenarioId only)

**Capacity**: On-Demand

**TTL**: 30 days (optional, for cost control)

---

### Configuration Table

**Table Name**: `marginwise-config-mvp`

**Partition Key**: `configKey` (String)

**Attributes**:

```
{
  "configKey": "rentability_thresholds" (PK),
  "value": {
    "safe": 40,
    "caution": 20
  },
  "version": 1,
  "updatedAt": 1705326600000,
  "description": "Thresholds for rentability classification"
}
```

**Other keys**:
- `demo_products_seed`: Array of demo products to load on startup
- `bedrock_model_id`: Active Bedrock model ID
- `api_rate_limit`: Rate limit per IP or API key

---

## Error Handling and Graceful Degradation

### Error Categories

#### 1. Validation Errors (Client)

**When**: Invalid input (bad discount, missing product ID)

**Response**:
```json
{
  "statusCode": 400,
  "body": {
    "error": "VALIDATION_ERROR",
    "message": "Discount must be between 0 and 100%",
    "details": {
      "field": "discountPercent",
      "value": 150,
      "constraint": "0-100"
    }
  }
}
```

**Frontend Handling**:
```javascript
// In APIClient.request()
if (response.status === 400) {
  const error = await response.json();
  throw new ValidationError(error.message, error.details);
}

// In UIController
try {
  await app.handleScenarioQuery(query);
} catch (error) {
  if (error instanceof ValidationError) {
    ui.showFieldError(error.details.field, error.message);
  }
}
```

---

#### 2. Not Found Errors (Resource Missing)

**When**: Product doesn't exist in DynamoDB

**Response**:
```json
{
  "statusCode": 404,
  "body": {
    "error": "PRODUCT_NOT_FOUND",
    "message": "Product 'unknown_product' not found",
    "suggestedProducts": ["cafe_mediano", "medialuna"]
  }
}
```

**Frontend Handling**:
```javascript
// Show product selector with suggestions
ui.showProductNotFound(error.suggestedProducts);
```

---

#### 3. Service Unavailable (Bedrock Timeout)

**When**: Bedrock takes >30 seconds or is overloaded

**Response**:
```json
{
  "statusCode": 503,
  "body": {
    "error": "BEDROCK_UNAVAILABLE",
    "code": "SERVICE_UNAVAILABLE",
    "message": "AI service temporarily unavailable. Use the form below.",
    "retryAfter": 30
  }
}
```

**Frontend Handling**:
```javascript
// Show form fallback
if (error.code === 'BEDROCK_UNAVAILABLE') {
  ui.showFormFallback();
  ui.showMessage('AI is temporarily unavailable. Use manual form:', 'info');
}
```

---

#### 4. Internal Server Error (Lambda Crash)

**When**: Unexpected error in business logic (division by zero, etc.)

**Response**:
```json
{
  "statusCode": 500,
  "body": {
    "error": "INTERNAL_ERROR",
    "message": "An unexpected error occurred",
    "requestId": "abc-123-def-456"
  }
}
```

**Logging** (CloudWatch):
```json
{
  "timestamp": "2024-01-15T10:30:00Z",
  "requestId": "abc-123-def-456",
  "level": "ERROR",
  "function": "calculateMarginHandler",
  "error": "Division by zero",
  "productId": "cafe_mediano",
  "params": { "price": 0 }
}
```

**Frontend Handling**:
```javascript
catch (error) {
  if (error.code === 'INTERNAL_ERROR') {
    ui.showError('Something went wrong. Please try again or contact support.');
    logErrorToSentry(error);
  }
}
```

---

### Graceful Degradation Strategy

#### Scenario: Bedrock Unavailable

**Current State**:
- User submits natural language query
- Lambda calls Bedrock
- Bedrock timeout / 503

**Graceful Fallback**:
1. Catch BedrockError in handler
2. Return 503 with `code: "BEDROCK_UNAVAILABLE"`
3. Frontend shows message: "AI is temporarily unavailable. Use the form below."
4. Display form with:
   - Product selector
   - Discount percentage input
   - Calculate button
5. User fills form manually
6. Same calculation engine processes the request
7. Result is shown without explanation

**Code**:
```javascript
// Handler
async function interpretScenarioHandler(event) {
  try {
    const result = await bedrockClient.interpretQuery(query);
    return { statusCode: 200, body: { result } };
  } catch (error) {
    if (error instanceof BedrockError) {
      return {
        statusCode: 503,
        body: {
          error: 'BEDROCK_UNAVAILABLE',
          fallbackFormUrl: '/form-fallback.html'
        }
      };
    }
    throw error;
  }
}

// Frontend
if (response.status === 503) {
  const data = await response.json();
  if (data.error === 'BEDROCK_UNAVAILABLE') {
    ui.showFormFallback();
  }
}
```

---

#### Scenario: DynamoDB Unavailable

**Current State**:
- Lambda requests products from DynamoDB
- DynamoDB timeout / 503

**Graceful Fallback**:
1. Catch DynamoDB error
2. Load cached demo products from memory or S3
3. Show message: "Using cached products. Data may be out of date."
4. Continue with calculations

**Code**:
```javascript
async function listProductsHandler(event) {
  try {
    const products = await dynamodbClient.queryProducts();
    return { statusCode: 200, body: { products } };
  } catch (error) {
    console.warn('DynamoDB error, using fallback:', error.message);
    
    const fallbackProducts = require('./fallbackProducts.json');
    return {
      statusCode: 200,
      body: {
        products: fallbackProducts,
        cached: true,
        message: 'Using cached data.'
      }
    };
  }
}
```

---

### Error Logging (CloudWatch)

**Structured Logging**:
```javascript
// logger.js
function logError(context, error, metadata = {}) {
  const logEntry = {
    timestamp: new Date().toISOString(),
    requestId: context.awsRequestId,
    level: 'ERROR',
    function: context.functionName,
    error: {
      name: error.name,
      message: error.message,
      code: error.code
    },
    metadata: metadata,
    // DO NOT log: user queries, full pricing data, sensitive business info
  };
  
  console.error(JSON.stringify(logEntry));
}

// In handler
catch (error) {
  logError(context, error, {
    productId: productId,
    discountPercent: discountPercent
    // NOT the full scenario result if it contains sensitive data
  });
}
```

---

## Security and Authentication Model

### Authentication Architecture

```
┌─────────────────────────────────────────┐
│          Web Browser                    │
│    (User session, local storage)        │
└───────────┬───────────────────────────┘
            │ HTTPS
            │ Authorization: Bearer {token}
            ▼
        API Gateway
        ├─ CORS validation
        ├─ Request signing (AWS SigV4)
        ├─ Rate limiting
        └─ Logging
            │
            ▼
        Lambda
        ├─ Token validation (if applicable)
        ├─ Input sanitization
        └─ Business logic
```

### MVP Security Model

**For MVP (Unauthenticated Public API)**:

1. **API Gateway CORS Configuration**:
```json
{
  "AllowedOrigins": ["https://www.example.com"],
  "AllowedMethods": ["POST", "OPTIONS"],
  "AllowedHeaders": ["Content-Type", "X-Request-ID"],
  "MaxAge": 3600
}
```

2. **API Key** (Optional, for tracking):
```
POST /api/margin/calculate
X-API-Key: demo-public-key
X-Request-ID: abc-123-def
Content-Type: application/json

{ "productId": "cafe_mediano", "discountPercent": 20 }
```

3. **Rate Limiting** (API Gateway Throttle):
```
Burst limit: 1000 requests/second
Rate limit: 100 requests/second per IP
```

4. **Request Signing** (Future, with authentication):
```
Authorization: AWS4-HMAC-SHA256 Credential=...
```

---

### Input Sanitization

```javascript
// validation.js

function sanitizeString(input, maxLength = 1000) {
  if (typeof input !== 'string') return '';
  
  // Remove HTML/script tags
  let sanitized = input
    .replace(/<[^>]*>/g, '')
    .trim();
  
  // Truncate
  if (sanitized.length > maxLength) {
    sanitized = sanitized.substring(0, maxLength);
  }
  
  return sanitized;
}

function validateProductId(productId) {
  // Only alphanumeric, underscore, dash
  if (!/^[a-z0-9_-]+$/.test(productId)) {
    throw new ValidationError('INVALID_PRODUCT_ID');
  }
  return productId;
}

function validateDiscount(discount) {
  const num = parseFloat(discount);
  
  if (isNaN(num)) {
    throw new ValidationError('DISCOUNT_NOT_NUMBER');
  }
  
  if (num < 0 || num > 100) {
    throw new ValidationError('DISCOUNT_OUT_OF_RANGE', '0-100%');
  }
  
  return num;
}
```

---

### Secrets Management

**Environment Variables** (not in code):
```
BEDROCK_MODEL_ID=claude-3-haiku
DYNAMODB_TABLE_PRODUCTS=marginwise-products-mvp
DYNAMODB_TABLE_SCENARIOS=marginwise-scenarios-mvp
FRONTEND_URL=https://www.example.com
AWS_REGION=us-east-1
LOG_LEVEL=INFO
```

**AWS Secrets Manager** (for sensitive data, future):
```
/marginwise/api-key
/marginwise/slack-webhook
/marginwise/analytics-token
```

**No secrets in code, .env files, or git history**.

---

### Logging and Monitoring

**What to log**:
- ✓ Error codes and messages
- ✓ Performance metrics (response times)
- ✓ API call counts
- ✓ Classification results (profitable/caution/unprofitable)
- ✓ Bedrock request/response timing

**What NOT to log**:
- ✗ User queries (privacy)
- ✗ Full pricing data (business sensitivity)
- ✗ Product costs and margins (competitive)
- ✗ API keys or tokens

---

## Deployment Architecture

### Infrastructure as Code (AWS SAM)

**File**: `backend/template.yaml`

```yaml
AWSTemplateFormatVersion: '2010-09-09'
Transform: AWS::Serverless-2013-12-01

Description: 'MarginWise MVP - Serverless pricing simulator'

Parameters:
  Environment:
    Type: String
    Default: dev
    AllowedValues: [dev, staging, prod]
  FrontendUrl:
    Type: String
    Default: https://localhost:3000
  BedrockModelId:
    Type: String
    Default: claude-3-haiku

Globals:
  Function:
    Timeout: 30
    MemorySize: 256
    Runtime: nodejs18.x
    Environment:
      Variables:
        BEDROCK_MODEL_ID: !Ref BedrockModelId
        DYNAMODB_TABLE_PRODUCTS: !Ref ProductsTable
        DYNAMODB_TABLE_SCENARIOS: !Ref ScenariosTable
        DYNAMODB_TABLE_CONFIG: !Ref ConfigTable
        FRONTEND_URL: !Ref FrontendUrl
        AWS_REGION: !Ref AWS::Region
        LOG_LEVEL: INFO

Resources:
  # ========== API GATEWAY ==========
  
  ApiGateway:
    Type: AWS::Serverless::Api
    Properties:
      StageName: !Ref Environment
      Cors:
        AllowMethods: 'POST, OPTIONS'
        AllowHeaders: 'Content-Type, X-Request-ID, X-API-Key'
        AllowOrigin: !Ref FrontendUrl
      EndpointConfiguration: REGIONAL

  # ========== LAMBDA FUNCTIONS ==========

  ListProductsFunction:
    Type: AWS::Serverless::Function
    Properties:
      FunctionName: marginwise-list-products
      CodeUri: src/handlers/listProducts.js
      Handler: index.handler
      Policies:
        - DynamoDBReadPolicy:
            TableName: !Ref ProductsTable
      Events:
        ApiEvent:
          Type: Api
          Properties:
            RestApiId: !Ref ApiGateway
            Path: /api/products/list
            Method: POST

  CalculateMarginFunction:
    Type: AWS::Serverless::Function
    Properties:
      FunctionName: marginwise-calculate-margin
      CodeUri: src/handlers/calculateMargin.js
      Handler: index.handler
      Policies:
        - DynamoDBReadPolicy:
            TableName: !Ref ProductsTable
        - DynamoDBWritePolicy:
            TableName: !Ref ScenariosTable
      Events:
        ApiEvent:
          Type: Api
          Properties:
            RestApiId: !Ref ApiGateway
            Path: /api/margin/calculate
            Method: POST

  InterpretScenarioFunction:
    Type: AWS::Serverless::Function
    Properties:
      FunctionName: marginwise-interpret-scenario
      CodeUri: src/handlers/interpretScenario.js
      Handler: index.handler
      Timeout: 60  # Bedrock can be slow
      MemorySize: 512
      Policies:
        - DynamoDBReadPolicy:
            TableName: !Ref ProductsTable
        - Statement:
            - Effect: Allow
              Action:
                - bedrock:InvokeModel
              Resource: !Sub 'arn:aws:bedrock:${AWS::Region}::foundation-model/anthropic.claude*'
      Events:
        ApiEvent:
          Type: Api
          Properties:
            RestApiId: !Ref ApiGateway
            Path: /api/scenario/interpret
            Method: POST

  ExplainResultFunction:
    Type: AWS::Serverless::Function
    Properties:
      FunctionName: marginwise-explain-result
      CodeUri: src/handlers/explainResult.js
      Handler: index.handler
      Timeout: 60
      MemorySize: 512
      Policies:
        - Statement:
            - Effect: Allow
              Action:
                - bedrock:InvokeModel
              Resource: !Sub 'arn:aws:bedrock:${AWS::Region}::foundation-model/anthropic.claude*'
      Events:
        ApiEvent:
          Type: Api
          Properties:
            RestApiId: !Ref ApiGateway
            Path: /api/result/explain
            Method: POST

  # ========== DYNAMODB TABLES ==========

  ProductsTable:
    Type: AWS::DynamoDB::Table
    Properties:
      TableName: !Sub 'marginwise-products-${Environment}'
      BillingMode: PAY_PER_REQUEST
      AttributeDefinitions:
        - AttributeName: productId
          AttributeType: S
        - AttributeName: isDemo
          AttributeType: S
        - AttributeName: createdAt
          AttributeType: N
      KeySchema:
        - AttributeName: productId
          KeyType: HASH
      GlobalSecondaryIndexes:
        - IndexName: isDemo-createdAt-index
          KeySchema:
            - AttributeName: isDemo
              KeyType: HASH
            - AttributeName: createdAt
              KeyType: RANGE
          Projection:
            ProjectionType: ALL
      TimeToLiveSpecification:
        AttributeName: ttl
        Enabled: true
      Tags:
        - Key: Application
          Value: MarginWise

  ScenariosTable:
    Type: AWS::DynamoDB::Table
    Properties:
      TableName: !Sub 'marginwise-scenarios-${Environment}'
      BillingMode: PAY_PER_REQUEST
      AttributeDefinitions:
        - AttributeName: scenarioId
          AttributeType: S
        - AttributeName: createdAt
          AttributeType: N
      KeySchema:
        - AttributeName: scenarioId
          KeyType: HASH
        - AttributeName: createdAt
          KeyType: RANGE
      TimeToLiveSpecification:
        AttributeName: ttl
        Enabled: true

  ConfigTable:
    Type: AWS::DynamoDB::Table
    Properties:
      TableName: !Sub 'marginwise-config-${Environment}'
      BillingMode: PAY_PER_REQUEST
      AttributeDefinitions:
        - AttributeName: configKey
          AttributeType: S
      KeySchema:
        - AttributeName: configKey
          KeyType: HASH

  # ========== CLOUDWATCH ==========

  ApiLogGroup:
    Type: AWS::Logs::LogGroup
    Properties:
      LogGroupName: !Sub '/aws/apigateway/marginwise-${Environment}'
      RetentionInDays: 7

  LambdaLogGroup:
    Type: AWS::Logs::LogGroup
    Properties:
      LogGroupName: !Sub '/aws/lambda/marginwise-${Environment}'
      RetentionInDays: 7

Outputs:
  ApiEndpoint:
    Description: API Gateway endpoint URL
    Value: !Sub 'https://${ApiGateway}.execute-api.${AWS::Region}.amazonaws.com/${Environment}'
    Export:
      Name: !Sub 'marginwise-api-${Environment}'

  ProductsTableName:
    Description: DynamoDB products table name
    Value: !Ref ProductsTable

  ScenariosTableName:
    Description: DynamoDB scenarios table name
    Value: !Ref ScenariosTable
```

---

### Deployment Steps

**1. Backend Deployment**:
```bash
#!/bin/bash
# scripts/deploy-backend.sh

set -e

ENVIRONMENT=${1:-dev}
FRONTEND_URL=${2:-"https://localhost:3000"}

echo "Deploying MarginWise backend to $ENVIRONMENT..."

cd backend

# Install dependencies
npm ci

# Run tests
npm run test

# Build / package
sam build

# Deploy
sam deploy \
  --parameter-overrides \
    Environment=$ENVIRONMENT \
    FrontendUrl=$FRONTEND_URL \
  --stack-name marginwise-$ENVIRONMENT \
  --capabilities CAPABILITY_IAM \
  --region us-east-1

echo "Backend deployed successfully!"
```

**2. Frontend Deployment**:
```bash
#!/bin/bash
# scripts/deploy-frontend.sh

set -e

ENVIRONMENT=${1:-dev}
API_ENDPOINT=$2

echo "Building and deploying MarginWise frontend..."

cd frontend

# Build / bundle
npm run build

# Deploy to S3
aws s3 sync ./dist s3://marginwise-frontend-$ENVIRONMENT/ --delete

# Invalidate CloudFront cache
aws cloudfront create-invalidation \
  --distribution-id E123EXAMPLE \
  --paths "/*"

echo "Frontend deployed successfully!"
```

**3. Load Demo Data**:
```bash
#!/bin/bash
# scripts/load-test-data.sh

ENVIRONMENT=${1:-dev}

echo "Loading demo data..."

aws dynamodb batch-write-item \
  --request-items file://data/demo-products.json \
  --region us-east-1

aws dynamodb put-item \
  --table-name marginwise-config-$ENVIRONMENT \
  --item '{
    "configKey": {"S": "rentability_thresholds"},
    "value": {"M": {
      "safe": {"N": "40"},
      "caution": {"N": "20"}
    }}
  }' \
  --region us-east-1

echo "Demo data loaded!"
```

---

## Testing Strategy

### Unit Tests (Deterministic Functions)

**Test Framework**: Jest

**Coverage Target**: 90%+ for `lib/pricingEngine.js` and `lib/formulas.js`

**Example Test Suite** (`tests/unit/pricingEngine.test.js`):

```javascript
const { calculateMargin, applyDiscount, simulate2x1Promotion } = require('../../src/lib/pricingEngine');

describe('Pricing Engine', () => {
  
  describe('calculateMargin', () => {
    it('should calculate margin for base product', () => {
      const product = {
        price: 2500,
        costInsumos: 800,
        costEmpaque: 150,
        costOperativo: 400,
        commissionPercent: 0,
        commissionFixed: 0
      };
      
      const result = calculateMargin(product, {});
      
      expect(result.base.costTotal).toBe(1350);
      expect(result.base.profit).toBe(1150);
      expect(result.base.marginPercent).toBeCloseTo(46, 1);
    });
    
    it('should include commission in cost calculation', () => {
      const product = {
        price: 1000,
        costInsumos: 300,
        costEmpaque: 50,
        costOperativo: 100,
        commissionPercent: 2.5,  // 2.5% of price
        commissionFixed: 0
      };
      
      const result = calculateMargin(product, {});
      
      expect(result.base.commissionPercentage).toBe(25);  // 1000 * 0.025
      expect(result.base.costTotal).toBe(475);
      expect(result.base.profit).toBe(525);
    });
    
    it('should handle zero price correctly', () => {
      const product = {
        price: 0,
        costInsumos: 100,
        costEmpaque: 10,
        costOperativo: 50,
        commissionPercent: 0,
        commissionFixed: 0
      };
      
      expect(() => {
        calculateMargin(product, {});
      }).toThrow('Price cannot be zero');
    });
  });
  
  describe('applyDiscount', () => {
    it('should reduce price by discount percentage', () => {
      expect(applyDiscount(1000, 20)).toBe(800);
      expect(applyDiscount(2500, 10)).toBe(2250);
    });
    
    it('should reject invalid discounts', () => {
      expect(() => applyDiscount(1000, -10)).toThrow('Discount out of range');
      expect(() => applyDiscount(1000, 150)).toThrow('Discount out of range');
    });
    
    it('should handle edge case of 100% discount', () => {
      expect(applyDiscount(1000, 100)).toBe(0);
    });
  });
  
  describe('simulate2x1Promotion', () => {
    it('should calculate loss for 2x1 on expensive product', () => {
      const product = {
        price: 1000,
        costInsumos: 300,
        costEmpaque: 50,
        costOperativo: 100,
        commissionPercent: 0,
        commissionFixed: 0
      };
      
      const result = simulate2x1Promotion(product);
      
      expect(result.promotionMetrics.revenuePerOperation).toBe(1000);
      expect(result.promotionMetrics.costPerOperation).toBe(900);  // 450 * 2
      expect(result.promotionMetrics.profitPerOperation).toBe(100);
      expect(result.classification).toBe('profitable');
    });
  });
});
```

---

### Integration Tests (Lambda + DynamoDB)

**Framework**: Jest with AWS SDK mock

```javascript
const AWS = require('aws-sdk');
const calculateMarginHandler = require('../../src/handlers/calculateMargin').handler;

jest.mock('aws-sdk');

describe('calculateMargin Handler', () => {
  
  beforeEach(() => {
    AWS.DynamoDB.DocumentClient.prototype.get = jest.fn()
      .mockResolvedValue({
        Item: {
          productId: 'test-product',
          name: 'Test',
          price: 1000,
          costInsumos: 300,
          costEmpaque: 50,
          costOperativo: 100,
          commissionPercent: 0,
          commissionFixed: 0
        }
      });
  });
  
  it('should return 200 with calculation result', async () => {
    const event = {
      body: JSON.stringify({
        productId: 'test-product',
        discountPercent: 20
      })
    };
    
    const response = await calculateMarginHandler(event);
    
    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.result.scenario.marginPercent).toBeDefined();
  });
  
  it('should return 404 if product not found', async () => {
    AWS.DynamoDB.DocumentClient.prototype.get.mockResolvedValueOnce({});
    
    const event = {
      body: JSON.stringify({
        productId: 'nonexistent'
      })
    };
    
    const response = await calculateMarginHandler(event);
    
    expect(response.statusCode).toBe(404);
  });
});
```

---

### Frontend Tests

**Framework**: Jest + jsdom

```javascript
// tests/ui.test.js

const UIController = require('../src/js/ui');

describe('UIController', () => {
  let controller;
  
  beforeEach(() => {
    document.body.innerHTML = `
      <div id="results"></div>
      <div id="classification-badge"></div>
    `;
    controller = new UIController();
  });
  
  it('should render classification badge', () => {
    const badge = controller.createClassificationBadge('profitable');
    
    expect(badge.innerHTML).toContain('Rentable');
    expect(badge.className).toContain('badge--profitable');
  });
  
  it('should format currency correctly', () => {
    const formatted = Formatter.formatCurrency(2500, 'ARS');
    
    expect(formatted).toContain('2.500');
    expect(formatted).toContain('ARS');
  });
});
```

---

## Summary

This comprehensive technical design covers all aspects of the MarginWise MVP:

1. ✓ **System Architecture**: Serverless AWS with Lambda, API Gateway, DynamoDB, Bedrock
2. ✓ **Data Flow**: Clear diagrams for discount simulation, natural language interpretation, and explanation
3. ✓ **Lambda Functions**: 6 functions with pseudocode and error handling
4. ✓ **API Gateway**: REST endpoints with CORS and rate limiting
5. ✓ **DynamoDB Schemas**: Products, Scenarios, Config tables with proper indexing
6. ✓ **Frontend**: HTML5, CSS3, vanilla JavaScript with accessibility compliance
7. ✓ **Pricing Engine**: Deterministic formulas for margin, discount, 2x1, break-even
8. ✓ **Bedrock Integration**: Intent interpretation and result explanation with fallback
9. ✓ **Error Handling**: Comprehensive error categories and graceful degradation
10. ✓ **Security**: Sanitization, secrets management, logging best practices
11. ✓ **IaC**: AWS SAM template with all resources
12. ✓ **Testing**: Unit, integration, and frontend test examples with Jest

**Next Steps**:
- Implement backend Lambda functions and unit tests
- Implement frontend HTML, CSS, and JavaScript
- Set up local development environment with SAM CLI
- Deploy to AWS and test end-to-end
- Load demo products and validate calculations
- Gather user feedback and iterate
