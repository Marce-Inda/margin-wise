# Requirements Document

**Product:** MarginWise Full MVP Implementation

## Introduction

MarginWise is a web-based price and promotion simulator for small business owners. It allows users to load product information with associated costs, simulate pricing scenarios and promotions in natural language, and determine whether proposed changes maintain profitability. The MVP targets a coffee shop demo with three synthetic products, supporting discount simulations, two-for-one promotions, combo offers, and scenario comparisons. The system prioritizes deterministic financial calculations executed in AWS Lambda, with AI-driven interpretation and explanation via Amazon Bedrock.

## Glossary

- **Product_Catalog**: The collection of products with associated pricing, costs, and commission information stored in DynamoDB
- **Cost_Base**: The sum of ingredient cost, packaging cost, and allocated operational cost for a single unit
- **Margin_Percent**: The profit expressed as a percentage of the selling price, calculated as (profit ÷ price) × 100
- **Commission**: Either a fixed amount per unit or a percentage of the selling price, applied by payment processors or distribution channels
- **Scenario**: A hypothetical pricing or promotional change to be evaluated (e.g., "20% discount", "2x1 promotion")
- **Promotion_Type**: The category of promotional mechanism—percentage discount, fixed discount, 2x1 (buy two pay for one), or combo (bundled products)
- **Rentability_Classification**: A categorization of a scenario's profitability—profitable (≥40% margin), profitable with reduced margin (20%–39%), or unprofitable (<20%)
- **Rentability_Threshold**: A configurable percentage boundary that determines classification boundaries for margin scenarios
- **Deterministic_Calculation**: A financial computation that produces identical results given the same inputs, with no randomness or external dependencies
- **Bedrock_Model**: The Amazon Bedrock service using Claude model for natural language interpretation and result explanation
- **API_Gateway**: AWS API Gateway providing HTTPS endpoints for product operations, simulations, and natural language queries
- **DynamoDB_Table**: The serverless database storing product definitions, test scenarios, and configuration state
- **Frontend_Application**: The web-based user interface deployed via S3 and CloudFront or AWS Amplify, delivering accessible HTML, CSS, and JavaScript
- **Lambda_Handler**: An AWS Lambda function responding to API Gateway events, performing validation and business logic execution
- **Result_Contract**: The structured JSON response from the backend containing base scenario, simulated scenario, classification, and delta comparison
- **Rentability_Delta**: The change in profit per unit and margin percentage points between base and simulated scenarios

## Requirements

### Requirement 1: Product Data Model

**User Story:** As a business owner, I want to load products with their associated costs and commission information, so that I can establish the baseline for pricing analysis.

#### Acceptance Criteria

1. WHEN a product is selected or created, THE Product_Catalog SHALL contain the following attributes for each product:
   - productId (unique identifier in kebab-case format, e.g., "cafe_mediano")
   - name (human-readable product name)
   - price (current selling price in minor currency units, integer ≥ 0)
   - costInsumos (ingredient or acquisition cost in minor currency units, integer ≥ 0)
   - costEmpaque (packaging cost in minor currency units, integer ≥ 0)
   - costOperativo (allocated operational cost per unit in minor currency units, integer ≥ 0)
   - commissionPercent (percentage-based commission as decimal 0.0–100.0)
   - commissionFixed (fixed commission per unit in minor currency units, integer ≥ 0)
   - currency (three-letter ISO currency code, e.g., "ARS")

2. THE Product_Catalog SHALL support a minimum of three synthetic products for the coffee shop demo with distinct price-to-cost ratios

3. WHEN a product record is retrieved from DynamoDB, THE system SHALL validate that all numeric fields are non-negative integers and commissionPercent is between 0 and 100 inclusive

4. WHERE a product creation request is submitted, THE system SHALL reject the request IF any required field is missing or malformed, returning a structured error response with field-level validation messages

5. WHILE storing a product in DynamoDB, THE system SHALL maintain data consistency by enforcing the DynamoDB schema defined in backend/template.yaml

### Requirement 2: Cost and Commission Calculation

**User Story:** As a business owner, I want an exact, deterministic calculation of my total cost per unit including all expenses, so that I can trust the margin results.

#### Acceptance Criteria

1. WHEN the Backend_Pricing_Engine receives a product record, THE system SHALL calculate Cost_Base as the sum of costInsumos, costEmpaque, and costOperativo using fixed-point arithmetic (no floating-point rounding)

2. WHEN calculating total cost with commission, THE system SHALL apply the formula: commission = (price × commissionPercent ÷ 100) + commissionFixed, then cost_total = Cost_Base + commission

3. THE Backend_Pricing_Engine SHALL return cost calculations rounded to two decimal places for display only, while maintaining full precision for all subsequent calculations

4. WHEN the same product and price input are submitted twice within a 1-hour window, THE system SHALL return identical cost and profit figures to demonstrate deterministic behavior

5. IF an invalid price (negative or non-integer) is provided, THEN THE system SHALL reject the request with a 400 error and a message specifying "price must be a non-negative integer"

6. WHERE a commission exceeds the selling price (resulting in negative profit), THE system SHALL calculate the negative profit correctly and classify the result as unprofitable without automatic correction

### Requirement 3: Margin Percentage Calculation

**User Story:** As a business owner, I want to see my current profit margin as a percentage, so that I can compare it against my business targets.

#### Acceptance Criteria

1. WHEN calculating margin for a product at its current price, THE system SHALL compute margin_percent = ((price - cost_total) ÷ price) × 100 and return the result as a decimal rounded to one decimal place for display

2. IF the calculated price is zero or negative, THEN THE system SHALL return an error message stating "cannot calculate margin for price ≤ 0"

3. WHEN a margin calculation is performed, THE Result_Contract SHALL include the base margin_percent field with two decimal places of precision

4. THE system SHALL validate that all intermediate calculations in margin computation use sufficient precision to avoid rounding errors that exceed 0.01 percentage points

5. WHILE displaying margin results to the user, THE Frontend_Application SHALL show margin_percent with one decimal place and append the percent symbol

### Requirement 4: Natural Language Scenario Interpretation

**User Story:** As a business owner, I want to describe my pricing question in everyday language, so that I do not need to understand technical parameters.

#### Acceptance Criteria

1. WHEN a user submits a free-text query to the interpret-scenario endpoint, THE system SHALL pass the query to the Bedrock_Model with a structured prompt requesting extraction of:
   - intent (the type of scenario: simulate_discount, simulate_commission_change, simulate_promotion, simulate_target_margin)
   - productId (the affected product identifier)
   - discountPercent (percentage discount if applicable, or null)
   - discountFixed (fixed currency amount discount if applicable, or null)
   - commissionPercent (new commission percentage if applicable, or null)
   - targetMarginPercent (desired margin percentage if applicable, or null)
   - promotionType (category of promotion: percentage_discount, fixed_discount, 2x1, combo, or null)
   - confidence (Bedrock confidence score 0.0–1.0)

2. WHEN Bedrock cannot determine the intent or required fields with ≥80% confidence, THE system SHALL request clarification from the user with specific prompts (e.g., "Which product?" or "What is the discount percentage?")

3. IF the user query contains invalid data (e.g., negative discount, discount > 100%), THEN THE system SHALL request corrected input before proceeding to calculation

4. WHERE a natural language query is ambiguous (e.g., "What about a promotion?"), THE system SHALL ask the user to specify the product, type of promotion, and magnitude

5. WHEN Bedrock returns an interpretation, THE Backend_Pricing_Engine SHALL validate the extracted parameters against business rules (discount 0–100%, commission 0–100%, margin 0–100%)

### Requirement 5: Percentage Discount Simulation

**User Story:** As a business owner, I want to simulate a percentage discount on a product, so that I can see how it affects my profit and margin.

#### Acceptance Criteria

1. WHEN the system receives a discount simulation request with a valid productId and discountPercent (0–100), THE Backend_Pricing_Engine SHALL calculate:
   - scenario_price = base_price × (1 - discountPercent ÷ 100)
   - cost remains unchanged from base scenario
   - scenario_profit = scenario_price - cost_total
   - scenario_margin_percent = (scenario_profit ÷ scenario_price) × 100

2. IF discountPercent is outside the range 0–100 (inclusive), THEN THE system SHALL reject the request with a 400 error and message "discount must be between 0 and 100%"

3. THE system SHALL create a Result_Contract containing:
   - base.price, base.cost, base.profit, base.marginPercent (from current product state)
   - scenario.price, scenario.cost, scenario.profit, scenario.marginPercent (after discount)
   - classification (profitable, profitable_reduced_margin, or unprofitable based on scenario margin)
   - delta.profitPerUnit (scenario.profit - base.profit)
   - delta.marginPoints (scenario.marginPercent - base.marginPercent)
   - formulaVersion ("1.0")

4. WHEN scenario_price becomes zero or negative, THE system SHALL correctly calculate negative profit and classify the result as unprofitable

5. WHILE applying a discount, THE system SHALL preserve the original Cost_Base and commission structure unchanged

### Requirement 6: 2x1 Promotion Simulation

**User Story:** As a business owner, I want to simulate a 2x1 promotion (buy two, pay for one), so that I can determine if the increased volume justifies the reduced margin.

#### Acceptance Criteria

1. WHEN a 2x1 promotion simulation is requested for a valid productId, THE Backend_Pricing_Engine SHALL calculate per-transaction metrics:
   - operation_revenue = base_price × 1 (customer pays for one unit)
   - operation_cost = cost_per_unit × 2 (business delivers two units)
   - operation_profit = operation_revenue - operation_cost
   - operation_margin_percent = (operation_profit ÷ operation_revenue) × 100
   - average_profit_per_unit = operation_profit ÷ 2
   - average_margin_per_unit = operation_margin_percent (identical to operation_margin_percent)

2. THE Result_Contract for a 2x1 promotion SHALL include:
   - base fields (current single-unit scenario)
   - scenario fields (transaction-level metrics)
   - delta.profitPerUnit (average_profit_per_unit - base_profit)
   - delta.marginPoints (operation_margin_percent - base_marginPercent)
   - additionalContext.transactionMetrics with operation_revenue, operation_cost, operation_profit, operation_margin_percent

3. IF operation_revenue is zero or negative, THEN THE system SHALL return an error indicating "cannot simulate 2x1 for free or negative price"

4. WHEN simulating 2x1, THE system SHALL NOT modify product pricing or commission configuration; all results are hypothetical

5. THE Frontend_Application SHALL clearly label 2x1 scenario metrics as "per transaction" to distinguish from per-unit metrics

### Requirement 7: Combo Promotion Simulation

**User Story:** As a business owner, I want to simulate a combo offer combining multiple products, so that I can test whether bundling increases overall profitability.

#### Acceptance Criteria

1. WHEN a combo simulation request includes an array of product_ids and an optional combo_discount_percent, THE Backend_Pricing_Engine SHALL calculate:
   - combo_revenue = SUM(product_price × quantity) × (1 - combo_discount_percent ÷ 100)
   - combo_cost = SUM(product_cost × quantity)
   - combo_profit = combo_revenue - combo_cost
   - combo_margin_percent = (combo_profit ÷ combo_revenue) × 100

2. THE Result_Contract for a combo SHALL include:
   - base fields (each product's current margin individually)
   - scenario fields (combined metrics)
   - itemized breakdown showing each product's contribution to revenue and cost
   - delta.profitPerCombo (combo_profit - sum of base.profit values)
   - delta.marginPoints (combo_margin_percent - weighted average of individual margins)

3. IF any product_id in the combo array is invalid or missing from Product_Catalog, THEN THE system SHALL return a 404 error with a message listing missing products

4. WHERE a combo includes quantity values, THE system SHALL validate that all quantities are positive integers (≥1)

5. IF combo_discount_percent is specified, THE system SHALL validate it is between 0 and 100 inclusive

6. WHEN calculating combo margin, IF combo_revenue is zero or negative, THE system SHALL correctly compute negative margin and classify as unprofitable

### Requirement 8: Target Margin Calculation

**User Story:** As a business owner, I want to find the minimum price required to achieve a target profit margin, so that I can set prices that meet my financial goals.

#### Acceptance Criteria

1. WHEN a target margin request is submitted with a valid productId and targetMarginPercent (0–100), THE Backend_Pricing_Engine SHALL solve for the required price using:
   - required_price = cost_total ÷ (1 - targetMarginPercent ÷ 100)

2. THE Result_Contract for a target margin scenario SHALL include:
   - base fields (current price, cost, profit, margin)
   - scenario fields with calculated required_price to achieve the target
   - scenario.profit (calculated from required_price - cost_total)
   - scenario.marginPercent (which equals targetMarginPercent by formula)
   - delta.priceIncrease (required_price - base_price)
   - formulaUsed ("price = cost ÷ (1 - targetMargin%)")

3. IF targetMarginPercent is 100, THEN THE system SHALL return an error stating "cannot calculate price for 100% margin (would require infinite price)"

4. IF targetMarginPercent < (calculated minimum margin given current costs), THEN THE system SHALL calculate and return the achievable margin at current price without overriding user request

5. WHILE calculating required price, THE system SHALL use the current Cost_Base and commission structure

6. WHERE required_price is negative (which occurs when target margin exceeds cost structure feasibility), THE system SHALL return an error with explanation

### Requirement 9: Rentability Classification

**User Story:** As a business owner, I want an instant classification of whether a scenario is profitable, so that I can quickly assess viability.

#### Acceptance Criteria

1. WHEN a scenario calculation is complete, THE system SHALL classify the result into exactly one of three Rentability_Classifications:
   - "profitable" if scenario_margin_percent ≥ Rentability_Threshold_Safe
   - "profitable_reduced_margin" if Rentability_Threshold_Caution ≤ scenario_margin_percent < Rentability_Threshold_Safe
   - "unprofitable" if scenario_margin_percent < Rentability_Threshold_Caution

2. THE system SHALL load Rentability_Threshold values from environment variables RENTABILITY_THRESHOLD_SAFE and RENTABILITY_THRESHOLD_CAUTION at application startup

3. WHERE Rentability_Threshold_Safe and Rentability_Threshold_Caution are not configured, THE system SHALL use defaults: Safe=40%, Caution=20%

4. IF calculated scenario_margin_percent is exactly equal to a threshold boundary (e.g., exactly 40%), THE system SHALL classify into the higher category (profitable rather than reduced margin)

5. WHEN the Result_Contract is returned, THE classification field SHALL be included at the top level alongside base, scenario, delta, and formulaVersion

6. THE Frontend_Application SHALL render visual indicators (color, icon) corresponding to the classification without replacing the numeric margin value

### Requirement 10: Scenario Comparison

**User Story:** As a business owner, I want to compare multiple promotion scenarios side-by-side, so that I can choose the best option for my business.

#### Acceptance Criteria

1. WHEN a user requests a comparison with up to two scenario variations (e.g., "20% discount" vs "2x1"), THE system SHALL calculate both scenarios and return a comparison Result_Contract with:
   - base_scenario (current product state)
   - scenario_1 (first variation)
   - scenario_2 (second variation)
   - comparison array with delta fields for each scenario relative to base

2. THE comparison SHALL include columns for price, cost per unit, profit per unit, margin %, and profit delta

3. IF only one scenario is provided, THE system SHALL return a standard Result_Contract (not a comparison)

4. WHEN rendering a comparison, THE Frontend_Application SHALL display scenarios in tabular format with the base scenario as the first column and variations in subsequent columns

5. THE comparison table SHALL sort columns left to right: Base, then scenarios in the order requested

6. WHERE a scenario calculation fails (e.g., invalid product), THE system SHALL return an error for that scenario and may still return successful scenarios

### Requirement 11: Result Explanation via Bedrock

**User Story:** As a business owner, I want an explanation of the results in everyday language, so that I understand the implications for my business.

#### Acceptance Criteria

1. WHEN a scenario calculation completes successfully, THE system MAY send the Result_Contract (with base, scenario, classification, and delta) to Bedrock_Model to generate a natural language explanation

2. THE explanation request to Bedrock SHALL include ONLY the calculated Result_Contract data, NOT the original user query or sensitive business context

3. WHEN Bedrock generates an explanation, THE text SHALL:
   - Reiterate key numbers (price, cost, profit, margin) from the scenario
   - State the Rentability_Classification and what it means for the user
   - Highlight the profit delta (increase or decrease per unit compared to base)
   - Provide a clear recommendation (e.g., "This scenario is profitable but reduces your margin by 15 points")
   - Include a disclaimer that results are simulations and do not account for demand, inventory, or other business factors

4. IF Bedrock fails or times out, THE system SHALL return the calculated Result_Contract without explanation; the frontend SHALL continue to display numeric results

5. WHILE generating an explanation, THE system SHALL NOT modify the calculated values; Bedrock explanation is advisory only

6. WHERE the explanation text exceeds 500 characters, THE Frontend_Application MAY truncate it with a "Show more" expansion option

### Requirement 12: Web Interface Accessibility

**User Story:** As a business owner using assistive technology, I want the application to be fully keyboard navigable and screen-reader compatible, so that I can use MarginWise regardless of my abilities.

#### Acceptance Criteria

1. WHEN a user navigates the Frontend_Application using keyboard only (Tab, Shift+Tab, Enter, Escape), ALL interactive elements (buttons, inputs, links) SHALL be reachable and functional

2. THE Frontend_Application SHALL implement semantic HTML using correct element types: `<button>` for buttons, `<input>` for form fields, `<label>` for text labels linked to inputs via `for` attribute

3. WHEN a form field receives focus, THE Frontend_Application SHALL display a visible focus indicator (outline, border, or box-shadow) with contrast ratio ≥ 4.5:1 against the background

4. ALL text with intent to convey information (labels, messages, results) SHALL have contrast ratio ≥ 4.5:1 against their background color (WCAG AA standard)

5. WHERE form errors occur, THE system SHALL:
   - Display error message text (not icon-only)
   - Associate error message with the input field using `aria-describedby`
   - Use `aria-invalid="true"` on the erroneous field

6. WHEN a user submits a scenario request, THE Frontend_Application SHALL announce the result status (loading, success, error) to screen readers using `aria-live="polite"`

7. THE Frontend_Application SHALL include an `<h1>` on each page and use heading hierarchy (`<h2>`, `<h3>`) logically to structure content

8. ALL images and icons with semantic meaning SHALL include descriptive `alt` text; decorative images SHALL have empty `alt=""` attributes

9. WHILE displaying results, THE system SHALL present data in both tabular and text formats to support diverse user preferences

10. THE Frontend_Application SHALL allow text resizing up to 200% without horizontal scrolling for text content (exception: data tables may scroll)

### Requirement 13: API Endpoints - Products

**User Story:** As a frontend developer, I want REST endpoints to list and retrieve products, so that I can populate product selectors and product detail views.

#### Acceptance Criteria

1. WHEN a GET request is sent to `/api/products`, THE system SHALL return a JSON array of all products in Product_Catalog with status 200 OK

2. WHEN a GET request is sent to `/api/products/{productId}`, THE system SHALL return a single product with status 200 OK IF the productId exists, or 404 NOT FOUND if it does not

3. WHEN a POST request is sent to `/api/products` with a valid product payload (all required fields present and valid), THE system SHALL create the product in DynamoDB and return status 201 CREATED with the created product in the response body

4. IF a POST request is missing required fields or contains invalid data types, THE system SHALL return status 400 BAD REQUEST with a JSON error response indicating which fields failed validation

5. WHEN a product is retrieved, THE response SHALL include all fields defined in Product Data Model plus a computedFields object with:
   - Cost_Base (sum of cost components)
   - currentMarginPercent (calculated margin at current price)
   - commissionAmountAtCurrentPrice (commission × current price)

6. WHERE a product is created with a productId that already exists, THE system SHALL return 409 CONFLICT and reject the creation

7. WHEN any product endpoint returns an error, THE response SHALL include an error code (e.g., "PRODUCT_NOT_FOUND", "INVALID_PRICE") and a human-readable message

### Requirement 14: API Endpoints - Scenario Simulation

**User Story:** As a frontend developer, I want to send scenario parameters and receive calculated results, so that I can display margin simulations to users.

#### Acceptance Criteria

1. WHEN a POST request is sent to `/api/scenarios/discount` with productId and discountPercent, THE system SHALL return a Result_Contract with status 200 OK

2. WHEN a POST request is sent to `/api/scenarios/2x1` with productId, THE system SHALL return a Result_Contract optimized for 2x1 promotion with status 200 OK

3. WHEN a POST request is sent to `/api/scenarios/combo` with an array of product_ids and optional combo_discount_percent, THE system SHALL return a Result_Contract with itemized breakdown and status 200 OK

4. WHEN a POST request is sent to `/api/scenarios/target-margin` with productId and targetMarginPercent, THE system SHALL return a Result_Contract with required_price calculation and status 200 OK

5. IF a scenario request contains invalid or missing required fields, THE system SHALL return status 400 BAD REQUEST with field-level error details

6. IF a referenced productId does not exist, THE system SHALL return status 404 NOT FOUND with a message identifying the missing product

7. ALL scenario responses SHALL include the formulaVersion field to support future formula updates

8. WHEN a scenario calculation completes, THE system SHALL return response within 500ms (excluding Bedrock explanation time)

### Requirement 15: API Endpoints - Natural Language Query

**User Story:** As a frontend developer, I want to interpret natural language queries and return structured scenario parameters, so that users can ask questions conversationally.

#### Acceptance Criteria

1. WHEN a POST request is sent to `/api/query/interpret` with a text field containing a natural language query, THE system SHALL pass it to Bedrock_Model and return structured interpretation with status 200 OK

2. THE interpretation response SHALL include:
   - intent (enum: simulate_discount, simulate_commission_change, simulate_promotion, simulate_target_margin, unknown)
   - extractedParameters (object with productId, discountPercent, etc. as applicable)
   - confidence (0.0–1.0)
   - clarificationNeeded (boolean)
   - clarificationPrompts (array of strings if clarification needed)

3. IF Bedrock cannot interpret the query with ≥80% confidence, THE system SHALL set clarificationNeeded=true and return helpful prompts

4. IF Bedrock fails or times out, THE system SHALL return status 503 SERVICE_UNAVAILABLE with message "Bedrock service unavailable; please use the form-based scenario interface"

5. WHEN a query is successfully interpreted, THE Frontend_Application MAY use the structured parameters to auto-populate a form or directly calculate a scenario

6. WHERE a query is ambiguous (e.g., references no product), THE system SHALL request the missing information

7. WHEN a query contains context (e.g., "What about the coffee"), THE Bedrock_Model SHALL attempt to maintain context from previous queries within the same session

### Requirement 16: API Endpoints - Result Explanation

**User Story:** As a frontend developer, I want to send calculated results to an endpoint and receive a natural language explanation, so that I can display human-friendly guidance.

#### Acceptance Criteria

1. WHEN a POST request is sent to `/api/query/explain` with a Result_Contract JSON body, THE system SHALL send it to Bedrock_Model and return an explanation text with status 200 OK

2. THE explanation response SHALL include:
   - explanation (string with natural language description of results)
   - recommendation (string with actionable guidance)
   - sentiment (enum: positive, neutral, negative based on profitability)

3. IF Bedrock fails, THE system SHALL return status 503 SERVICE_UNAVAILABLE and the frontend SHALL display the numeric Result_Contract without explanation

4. WHEN explaining results, THE Bedrock_Model SHALL NOT modify calculated values, only describe and interpret them

5. THE explanation text SHALL be limited to 1000 characters; longer content is truncated with indication

6. WHERE the Result_Contract is invalid or missing required fields, THE system SHALL return status 400 BAD REQUEST

### Requirement 17: DynamoDB Data Persistence

**User Story:** As a system administrator, I want products and scenarios to persist in DynamoDB, so that test data remains available between sessions.

#### Acceptance Criteria

1. WHEN a product is created via API, THE Backend_Pricing_Engine SHALL write it to DynamoDB with:
   - Partition Key: productId
   - Sort Key: (none, or timestamp if maintaining history)
   - TTL enabled for test/temporary products (optional)

2. WHEN a product is requested, THE system SHALL retrieve it from DynamoDB and return it without modification

3. WHEN a product is updated, THE system SHALL validate the new data against the schema before writing to DynamoDB; IF validation fails, the update is not persisted

4. WHERE DynamoDB write capacity is exceeded, THE Lambda handler SHALL return status 503 SERVICE_UNAVAILABLE with message "Database temporarily unavailable"

5. WHEN scenarios are stored (optional for MVP), THE system SHALL write them to a scenarios table with:
   - Partition Key: scenarioId (UUID)
   - Attributes: productId, scenarioType, parameters, result, timestamp

6. THE DynamoDB table schema SHALL be defined in backend/template.yaml (AWS SAM) with appropriate read/write capacity or autoscaling configuration

7. WHILE retrieving products, THE system SHALL cache results in memory for 60 seconds to reduce DynamoDB read load (optional optimization)

### Requirement 18: Frontend HTML & CSS Structure

**User Story:** As a frontend developer, I want clean, responsive HTML and accessible CSS, so that the application loads quickly and displays correctly on all devices.

#### Acceptance Criteria

1. THE Frontend_Application HTML file SHALL use semantic HTML5 tags (`<header>`, `<main>`, `<section>`, `<form>`, `<fieldset>`, `<legend>`)

2. THE Frontend_Application SHALL include responsive CSS using CSS Grid or Flexbox to adapt to mobile (320px), tablet (768px), and desktop (1024px+) viewports

3. WHEN the application is loaded on a mobile device, THE layout SHALL stack vertically and all controls SHALL be touch-friendly (minimum 44px × 44px touch targets)

4. THE Frontend_Application CSS SHALL use CSS custom properties (variables) for colors, spacing, and typography to enable consistent theming

5. WHERE a user resizes text to 200% zoom, THE layout SHALL not break; text SHALL remain readable and controls SHALL remain functional

6. THE Frontend_Application SHALL load all CSS and JavaScript as static assets (no inline styles for content)

7. WHEN the page loads, THE Frontend_Application SHALL display a loading state (spinner or skeleton) while API calls are in-flight

8. WHERE CSS files are modified, THE Frontend_Application build process SHALL version the CSS file (e.g., main.abc123.css) to ensure browser cache invalidation on updates

### Requirement 19: Frontend API Client

**User Story:** As a frontend developer, I want a reusable API client, so that I can call Lambda endpoints consistently from JavaScript.

#### Acceptance Criteria

1. WHEN the Frontend_Application is loaded, THE API client SHALL initialize with a baseURL from environment variable `VITE_API_BASE_URL` (or similar build-time variable)

2. THE API client SHALL provide methods for:
   - `listProducts()` → GET /api/products
   - `getProduct(productId)` → GET /api/products/{productId}
   - `createProduct(payload)` → POST /api/products
   - `simulateDiscount(productId, discountPercent)` → POST /api/scenarios/discount
   - `simulate2x1(productId)` → POST /api/scenarios/2x1
   - `simulateCombo(productIds, discountPercent)` → POST /api/scenarios/combo
   - `simulateTargetMargin(productId, targetMarginPercent)` → POST /api/scenarios/target-margin
   - `interpretQuery(queryText)` → POST /api/query/interpret
   - `explainResult(resultContract)` → POST /api/query/explain

3. WHEN any API call fails, THE client SHALL return a structured error object with:
   - status (HTTP status code)
   - error (error code from backend)
   - message (human-readable message)

4. WHERE the API base URL is not configured, THE client SHALL throw an error with message "API_BASE_URL not configured"

5. WHEN making API calls, THE client SHALL include the `Content-Type: application/json` header

6. WHERE API calls complete, THE client SHALL resolve the response body to JavaScript objects (auto JSON parsing)

### Requirement 20: Frontend Result Display

**User Story:** As a business owner, I want to see scenario results clearly displayed with visual comparisons, so that I can quickly understand the impact of my choices.

#### Acceptance Criteria

1. WHEN a scenario calculation completes, THE Frontend_Application SHALL display:
   - Base scenario section: current price, cost, profit, margin%
   - Simulated scenario section: projected price, cost, profit, margin%
   - Delta section: profit change per unit, margin point change
   - Classification section: rentability status with visual indicator (color, icon)

2. THE Frontend_Application SHALL render numeric values using locale-aware currency formatting (e.g., "2.500,00 ARS" for 2500 cents in Argentine peso locale)

3. WHERE a comparison is requested, THE Frontend_Application SHALL display a table with rows for price, cost, profit, margin% and columns for Base, Scenario 1, Scenario 2

4. WHEN margin% changes by more than 10 points, THE Frontend_Application SHALL highlight the delta with a warning color (orange or yellow)

5. WHEN a scenario is unprofitable (margin < 20%), THE Frontend_Application SHALL display a prominent alert box with the message "Caution: This scenario is not profitable"

6. THE result container SHALL include an "expand details" section revealing:
   - Calculation formula used
   - Rentability threshold values in effect
   - Formula version
   - Timestamp of calculation

7. WHILE displaying results, THE Frontend_Application SHALL update the DOM without page reload

8. WHERE Bedrock explanation is available, THE Frontend_Application SHALL display it below the numeric results in a gray box labeled "AI Explanation"

### Requirement 21: Frontend Form-Based Scenario Input

**User Story:** As a business owner using the form interface, I want structured inputs for each scenario type, so that I can test scenarios without natural language query.

#### Acceptance Criteria

1. THE Frontend_Application SHALL include form sections for:
   - Product selector (dropdown or list of available products)
   - Scenario type selector (percentage discount, 2x1, combo, target margin, commission change)
   - Input fields corresponding to the selected scenario type
   - Submit button

2. WHEN a user selects "Percentage Discount" scenario type, THE form SHALL show:
   - Product selector (required)
   - Discount percentage input (0–100, required)

3. WHEN a user selects "2x1 Promotion" scenario type, THE form SHALL show:
   - Product selector (required)
   - Confirmation message (e.g., "Buy 2, pay 1")

4. WHEN a user selects "Combo" scenario type, THE form SHALL show:
   - Multi-select for products (at least 2 required)
   - Optional discount percentage input (0–100)

5. WHEN a user selects "Target Margin" scenario type, THE form SHALL show:
   - Product selector (required)
   - Target margin percentage input (0–100, required)

6. WHERE form validation fails (e.g., discount > 100%), THE Frontend_Application SHALL display an inline error message linked to the specific field

7. WHEN the user clicks Submit, THE Frontend_Application SHALL:
   - Display a loading state
   - Call the appropriate API endpoint
   - Display results on success
   - Display error message on failure

### Requirement 22: Frontend Natural Language Query Input

**User Story:** As a business owner, I want to type a question naturally, so that I can explore scenarios without learning form parameters.

#### Acceptance Criteria

1. THE Frontend_Application SHALL include a "Ask MarginWise" text input field accepting free-form text queries

2. WHEN a user enters a query and presses Enter or clicks "Analyze", THE Frontend_Application SHALL:
   - Display a loading state
   - Call the `/api/query/interpret` endpoint
   - Receive structured interpretation

3. IF the interpretation has clarificationNeeded=true, THE Frontend_Application SHALL:
   - Display the clarificationPrompts to the user
   - Request user input for missing information
   - Resubmit the query with clarifications

4. IF the interpretation is successful, THE Frontend_Application SHALL:
   - Use the extracted parameters to call the appropriate scenario endpoint
   - Display the results as if submitted via form

5. WHERE the natural language interface fails (Bedrock unavailable), THE Frontend_Application SHALL display a message "Natural language interface is temporarily unavailable; please use the form above" and remain functional for form-based queries

6. WHEN a user submits a query with low confidence (<80%), THE Frontend_Application SHALL show a confirmation prompt like "Did you mean: [interpreted parameters]?" with options to accept or modify

### Requirement 23: Frontend Currency & Localization

**User Story:** As a business owner viewing results in my local currency, I want amounts displayed correctly, so that I understand the values in my context.

#### Acceptance Criteria

1. WHEN the Frontend_Application loads, THE system SHALL detect or accept a currency setting (MVP: ARS, future: multi-currency)

2. WHEN displaying prices, costs, and profits, THE Frontend_Application SHALL format them as:
   - Symbol placement (e.g., "$" prefix for ARS in future; MVP uses "ARS" label)
   - Thousands separator (comma or period as per locale)
   - Two decimal places (cents or minor currency units)
   - Example: "2.500,00 ARS" for 2500 cents

3. WHERE a user changes currency (future feature), THE Frontend_Application SHALL re-render all numeric displays with the new format

4. THE Frontend_Application SHALL display margin percentages consistently as "X.X%" (one decimal place)

5. WHEN displaying discount percentages in results, THE Frontend_Application SHALL show "X.X%" format matching margin display

### Requirement 24: Frontend Navigation & State Management

**User Story:** As a user, I want the application to remember my product selection and previous scenario, so that I can compare multiple scenarios without re-entering data.

#### Acceptance Criteria

1. WHEN a user selects a product, THE Frontend_Application SHALL store the selection in browser localStorage with key `selectedProductId`

2. WHEN the page is reloaded, THE Frontend_Application SHALL restore the previously selected product and populate the form

3. WHEN a user submits a scenario, THE Frontend_Application SHALL store the last 5 scenarios in browser sessionStorage with keys `scenario_1`, `scenario_2`, etc.

4. THE Frontend_Application SHALL provide a "Compare Scenarios" view listing recent scenarios with ability to select two for side-by-side comparison

5. WHERE browser localStorage is unavailable, THE Frontend_Application SHALL continue to function; session data is not persisted

6. WHEN a user navigates between pages (if any), THE Frontend_Application SHALL maintain form state using client-side state management (vanilla JS, Svelte, React, etc.)

### Requirement 25: Frontend Error Handling & User Feedback

**User Story:** As a user encountering an error, I want clear guidance on what went wrong and how to fix it, so that I can recover quickly.

#### Acceptance Criteria

1. WHEN an API call returns an error (4xx or 5xx), THE Frontend_Application SHALL display a user-friendly error message based on the error code:
   - 400 BAD REQUEST → "Please check your input and try again. [field details]"
   - 404 NOT FOUND → "Product not found. Please select a valid product."
   - 503 SERVICE_UNAVAILABLE → "Service temporarily unavailable. Please try again later."
   - 500 SERVER ERROR → "An unexpected error occurred. Our team has been notified."

2. WHEN a network error occurs (no internet), THE Frontend_Application SHALL display "No internet connection. Please check your network."

3. WHERE an error message contains a field reference, THE Frontend_Application SHALL highlight the erroneous field with a border or background color

4. WHEN a user action succeeds, THE Frontend_Application SHALL display a brief confirmation message (e.g., "Scenario calculated successfully") that disappears after 3 seconds

5. WHERE error messages are displayed, THE Frontend_Application SHALL NOT collapse the form; the user can correct input and retry

6. WHEN multiple errors occur, THE Frontend_Application SHALL display all error messages in a summary list with links to scroll to each field

### Requirement 26: S3 & CloudFront Deployment

**User Story:** As a site reliability engineer, I want to deploy the frontend to S3 with CloudFront distribution, so that content is delivered globally with low latency.

#### Acceptance Criteria

1. WHEN the frontend build process completes, THE build artifacts (HTML, CSS, JS) SHALL be uploaded to an S3 bucket with the naming convention `marginwise-frontend-{environment}`

2. THE S3 bucket configuration SHALL:
   - Block public access (IAM policy via CloudFront only)
   - Enable versioning for rollback capability
   - Enable server-side encryption (AES-256 or AWS KMS)

3. WHEN CloudFront distribution is created, THE origin SHALL point to the S3 bucket via Origin Access Identity (OAI), not public URL

4. THE CloudFront distribution configuration SHALL:
   - Set default root object to `index.html`
   - Enable gzip compression for HTML, CSS, JavaScript
   - Set cache TTL: 1 hour for HTML (index.html), 1 year for versioned assets
   - Enable HTTP/2 and HTTP/3

5. WHEN a user requests a path that does not exist (e.g., `/scenarios`), THE CloudFront custom error response SHALL serve `index.html` with 200 status (for SPA routing)

6. WHERE environment variables are needed (e.g., `VITE_API_BASE_URL`), THE build process SHALL inject them from deployment environment into the frontend bundle

7. WHEN deploying a new version, THE S3 bucket version ID SHALL be tracked for rollback; CloudFront cache SHALL be invalidated with path `/*`

### Requirement 27: AWS Lambda Function Structure

**User Story:** As a backend developer, I want Lambda functions organized by responsibility, so that code is maintainable and testable.

#### Acceptance Criteria

1. THE Backend_Pricing_Engine SHALL include separate Lambda handlers for:
   - `listProducts` (retrieves all products from DynamoDB)
   - `getProduct` (retrieves single product by ID)
   - `createProduct` (validates and writes product to DynamoDB)
   - `simulateDiscount` (calculates discount scenario)
   - `simulate2x1` (calculates 2x1 scenario)
   - `simulateCombo` (calculates combo scenario)
   - `simulateTargetMargin` (calculates required price for target margin)
   - `interpretQuery` (passes query to Bedrock_Model)
   - `explainResult` (passes Result_Contract to Bedrock_Model)

2. EACH Lambda handler SHALL:
   - Accept event object from API Gateway
   - Validate input parameters
   - Call business logic from `/backend/src/lib/`
   - Return structured JSON response with status code

3. WHERE a handler processes business logic, THE logic SHALL be in `/backend/src/lib/` files (pricingEngine.js, formulas.js) for reuse and unit testing

4. WHEN a handler encounters an error, THE response SHALL include:
   - statusCode (4xx or 5xx)
   - errorCode (e.g., "INVALID_DISCOUNT")
   - message (human-readable)

5. ALL Lambda handlers SHALL log to CloudWatch with structured JSON format including request ID, operation, and outcome (no sensitive business data)

### Requirement 28: AWS API Gateway Configuration

**User Story:** As a site reliability engineer, I want API Gateway configured securely and scalably, so that the application handles traffic reliably.

#### Acceptance Criteria

1. WHEN API Gateway is created, THE configuration SHALL:
   - Use REST API (or HTTP API for simpler setup)
   - Enable CORS to allow Frontend_Application domain
   - Implement request throttling (e.g., 1000 requests/second per account)
   - Enable request/response logging to CloudWatch

2. EACH API route SHALL be configured with:
   - HTTP method (GET, POST, etc.)
   - Resource path (e.g., `/products`, `/scenarios/discount`)
   - Lambda integration (mapping Lambda handler)
   - Response mapping (mapping Lambda output to HTTP response)

3. WHEN a request exceeds rate limit, THE API Gateway SHALL return 429 TOO MANY REQUESTS with message "Rate limit exceeded"

4. WHEN API Gateway logs are enabled, THE logs SHALL include request path, method, response code, latency, but NOT full request body (avoid logging sensitive query content)

5. WHERE a Lambda handler is mapped to multiple API methods, THE integration request/response templates SHALL be tested to ensure correct parameter mapping

6. WHEN a client sends a request with invalid HTTP method (e.g., DELETE on read-only endpoint), THE API Gateway SHALL return 405 METHOD NOT ALLOWED

### Requirement 29: AWS IAM Permissions

**User Story:** As a site reliability engineer, I want minimal IAM permissions for each Lambda function, so that security breaches are limited in scope.

#### Acceptance Criteria

1. EACH Lambda function SHALL have an execution role with ONLY the permissions it requires:
   - `listProducts` Lambda: DynamoDB read on products table only
   - `createProduct` Lambda: DynamoDB write on products table, DynamoDB read to check for duplicates
   - `interpretQuery` Lambda: Bedrock invoke on Claude model only (resource: specific model ARN)
   - `explainResult` Lambda: Bedrock invoke on Claude model only
   - All Lambdas: CloudWatch Logs write to their log group

2. NO Lambda execution role SHALL have wildcard (`*`) permissions for resource or action

3. WHEN a Lambda attempts an operation outside its permissions, THE AWS API SHALL return 403 Access Denied; THE Lambda error handler SHALL return 403 Forbidden to the client

4. WHERE Bedrock integration is used, THE Lambda execution role SHALL explicitly reference the Bedrock model ARN(s) to be invoked

5. ALL IAM policies SHALL be defined in backend/template.yaml (AWS SAM) or infrastructure-as-code for reproducibility

### Requirement 30: Environment Configuration

**User Story:** As a site reliability engineer, I want to configure the application via environment variables, so that I can deploy to multiple environments (dev, staging, prod) without code changes.

#### Acceptance Criteria

1. THE Backend_Pricing_Engine SHALL load configuration from environment variables at startup:
   - `DYNAMODB_TABLE_NAME` (name of products table)
   - `BEDROCK_MODEL_ID` (Bedrock model identifier, e.g., "anthropic.claude-3-haiku-20240307-v1:0")
   - `RENTABILITY_THRESHOLD_SAFE` (percentage, default 40)
   - `RENTABILITY_THRESHOLD_CAUTION` (percentage, default 20)
   - `FRONTEND_URL` (for CORS, e.g., "https://margin-wise.example.com")
   - `LOG_LEVEL` (debug, info, warn, error; default info)

2. WHERE environment variables are not set, THE backend SHALL use documented defaults or fail fast with clear error messages

3. WHEN deploying via AWS SAM, THE template.yaml SHALL accept environment variables as template parameters

4. THE Frontend_Application build process SHALL inject `VITE_API_BASE_URL` environment variable into the frontend bundle at build time

5. WHERE a secret value (AWS credentials, API keys) is needed, THE deployment SHALL use AWS Secrets Manager or Parameter Store, NOT environment variables in template.yaml

6. ALL required environment variables SHALL be documented in `.env.example` file at repository root

### Requirement 31: CloudWatch Monitoring & Logging

**User Story:** As a site reliability engineer, I want to monitor Lambda performance and errors, so that I can detect and respond to issues.

#### Acceptance Criteria

1. EACH Lambda function SHALL log to CloudWatch in structured JSON format including:
   - timestamp
   - requestId (trace ID for correlation)
   - operationName (e.g., "simulateDiscount")
   - inputSummary (parameter names, NOT values if sensitive)
   - outcome (success, error, timeout)
   - latencyMs (execution time)
   - errorCode (if failure)

2. WHERE a calculation error occurs, THE log entry SHALL include the error code and message, but NOT sensitive calculation inputs

3. WHEN Bedrock calls are made, THE log SHALL record:
   - bedrockModelId
   - bedrockLatencyMs
   - confidence score (if relevant)
   - outcome (success, error, throttled)

4. ALL Lambda logs SHALL be retained for at least 30 days in CloudWatch

5. WHEN creating CloudWatch alarms, THE metrics SHALL include:
   - Lambda error rate (target: < 1%)
   - Lambda duration P99 (target: < 5 seconds for all handlers except Bedrock queries)
   - API Gateway 5xx errors (target: 0)
   - Bedrock throttles (target: 0)

6. WHERE Bedrock response times exceed 10 seconds, THE log SHALL include a warning alert

### Requirement 32: Synthetic Test Data & Demo

**User Story:** As a user trying the MVP, I want to see the application with example products, so that I can understand its capabilities immediately.

#### Acceptance Criteria

1. WHEN the application loads, THE frontend SHALL load three synthetic products for a coffee shop demo:
   - "Café Mediano" (medium coffee): price ARS 2500, costs reflecting realistic espresso shop margins
   - "Café Grande" (large coffee): price ARS 3000, with proportional cost increase
   - "Brownie" (pastry): price ARS 1800, with different cost structure

2. EACH demo product SHALL be preconfigured in DynamoDB with realistic cost breakdown:
   - costInsumos (ingredient cost)
   - costEmpaque (cup, napkin, lid)
   - costOperativo (allocated barista time, rent, utilities)
   - commissionPercent (payment processor fee if applicable)

3. THE demo products SHALL yield margin percentages in the range 30–50% at current prices (realistic for coffee shops)

4. WHERE the user creates a new product, IT SHALL be stored in DynamoDB and persist for the session

5. WHEN the page is reloaded, THE synthetic demo products SHALL always be available; user-created products may not persist (optional for MVP)

6. THE Frontend_Application SHALL load demo products on initial page load and display them in the product selector

### Requirement 33: Input Validation - Financial Parameters

**User Story:** As the system, I want to validate all financial inputs, so that incorrect data cannot produce misleading results.

#### Acceptance Criteria

1. WHEN a price, cost, or amount value is submitted, THE system SHALL validate:
   - Is an integer (no decimals) OR a decimal with ≤2 places
   - Is non-negative (≥ 0)
   - Is not null/undefined
   - Does not exceed 999,999,999 (practical business limit)

2. WHEN a percentage value (discount, commission, margin) is submitted, THE system SHALL validate:
   - Is a decimal 0.0–100.0 (inclusive)
   - Is not null/undefined

3. IF validation fails for any field, THE system SHALL return a 400 error with the name of the failing field and the validation rule violated

4. WHERE a user submits a scenario with negative profit (price < cost), THE system SHALL accept and calculate it correctly, classifying as unprofitable (not reject)

5. WHEN validating productId, THE system SHALL confirm it exists in Product_Catalog; IF missing, return 404 NOT FOUND

### Requirement 34: Deterministic Calculation Verification

**User Story:** As a developer, I want to verify that all calculations are deterministic, so that I can trust the system's reliability.

#### Acceptance Criteria

1. FOR any given product data and scenario parameters, THE Backend_Pricing_Engine SHALL produce identical Result_Contract outputs across multiple executions (no random rounding, no floating-point variance)

2. WHEN unit tests are run for pricingEngine.js, formulas.js, and validation.js, THE tests SHALL cover:
   - Basic margin calculation with known inputs and expected outputs
   - 2x1 promotion calculation
   - Combo margin calculation
   - Discount simulation with boundary values (0%, 100%, 50%)
   - Commission calculations with both fixed and percentage components
   - Target margin price calculation

3. WHEN two developers calculate the same scenario on different machines, THE Result_Contract output SHALL be byte-for-byte identical (excluding timestamps)

4. WHERE a formula is updated, THE formulaVersion field in Result_Contract SHALL be incremented and documented

### Requirement 35: Error Handling & Graceful Degradation

**User Story:** As a user, I want the application to remain functional even if some services fail, so that I do not lose access to core features.

#### Acceptance Criteria

1. IF Amazon Bedrock is unavailable or times out, THE application SHALL:
   - Continue to function with form-based scenario input
   - Disable natural language query interface with clear message
   - Display calculated results without AI explanation
   - Allow users to access all core margin calculation features

2. IF DynamoDB is unavailable, THE application SHALL:
   - Display pre-cached product data (from initial load)
   - Display error message for create/update product operations
   - Allow simulations on cached products
   - Return 503 SERVICE_UNAVAILABLE for create/update operations

3. IF a Lambda function fails, THE API Gateway response SHALL include:
   - 500 status code
   - JSON error response with errorCode and message
   - Request ID for debugging

4. WHEN calculating scenarios, IF a referenced product cannot be found, THE system SHALL return 404 NOT FOUND, not proceed with null/default values

5. WHERE API calls fail, THE Frontend_Application SHALL display error message and allow retry without page reload

### Requirement 36: Security - Input Sanitization

**User Story:** As a security engineer, I want all user inputs sanitized, so that injection attacks are prevented.

#### Acceptance Criteria

1. WHEN a user submits a free-text query to the interpret endpoint, THE system SHALL:
   - Reject strings exceeding 500 characters
   - NOT execute the string as code or SQL
   - Pass it safely to Bedrock_Model as a user message (not system prompt)

2. WHERE numeric fields are submitted, THE system SHALL parse them as numbers only; non-numeric characters are rejected

3. WHEN a productId is submitted, THE system SHALL validate it matches the pattern `^[a-z0-9_-]+$` (lowercase, alphanumeric, underscore, hyphen only)

4. IF input contains suspicious patterns (e.g., `<script>`, `javascript:`, SQL keywords), THE system SHALL reject the request and log a security event

5. WHEN logging user input, THE system SHALL NOT log the full query string if it may contain sensitive business data; log only operation type and length

### Requirement 37: Accessibility - Testing & Compliance

**User Story:** As an accessibility advocate, I want assurance that the application meets accessibility standards, so that users with disabilities can participate equally.

#### Acceptance Criteria

1. THE Frontend_Application code SHALL pass automated accessibility checks:
   - axe DevTools (NPM: `@axe-core/react` or equivalent)
   - WAVE browser extension validation
   - Lighthouse accessibility audit (target: 90+)

2. WHEN the accessibility audit runs, THE report SHALL identify and document any WCAG AA violations found (zero critical violations required for MVP)

3. THE Frontend_Application keyboard navigation SHALL be testable:
   - Tab through all interactive elements
   - Enter/Space activates buttons
   - Escape closes modals (if any)
   - Arrow keys navigate lists (if implemented)

4. WHERE color is used to convey information (e.g., green for profitable), THE system SHALL ALSO use text, icons, or patterns to convey meaning

5. WHEN form errors occur, THE error messages SHALL be programmatically associated with fields using `aria-describedby`, not positioned visually only

6. THE Frontend_Application documentation SHALL include:
   - WCAG compliance statement (target: AA)
   - Known accessibility limitations (if any)
   - Instructions for keyboard-only navigation

### Requirement 38: Documentation - Backend Setup

**User Story:** As a backend developer, I want clear setup instructions, so that I can run the system locally and deploy it.

#### Acceptance Criteria

1. THE `/backend/README.md` file SHALL include:
   - Prerequisites (Node.js version, npm/yarn, AWS CLI, AWS account)
   - Local development setup (npm install, SAM CLI configuration)
   - Running tests (`npm test` command)
   - Running locally (`sam local start-api` or equivalent)
   - Deployment to AWS (step-by-step or script reference)
   - Environment variables required (reference to `.env.example`)

2. WHEN a developer clones the repository and follows the README, THEY SHALL be able to:
   - Install dependencies
   - Run all tests successfully
   - Start the application locally (Lambda and API Gateway)
   - Deploy to AWS

3. THE documentation SHALL include example curl or Postman requests for each API endpoint

4. WHERE IAM setup is required, THE README SHALL document required permissions or link to infrastructure-as-code

### Requirement 39: Documentation - Frontend Setup

**User Story:** As a frontend developer, I want clear setup instructions, so that I can run the UI locally and build for deployment.

#### Acceptance Criteria

1. THE `/frontend/README.md` file SHALL include:
   - Prerequisites (Node.js version, npm/yarn)
   - Local development setup (`npm install`, dev server command)
   - Environment variables needed (reference to `.env.example`)
   - Running tests (`npm test` command)
   - Building for production (`npm run build` command)
   - Deploying to S3/CloudFront or Amplify

2. WHEN a developer clones the repository and follows the README, THEY SHALL be able to:
   - Install dependencies
   - Run the development server (hot reload)
   - Run all tests successfully
   - Build production bundle
   - Understand deployment steps

3. THE documentation SHALL include screenshots or GIFs of the application UI demonstrating key features

4. WHERE build-time variables are injected, THE README SHALL explain how to set them (e.g., `VITE_API_BASE_URL`)

### Requirement 40: Documentation - Architecture & Design Decisions

**User Story:** As an architect reviewing the system, I want documented design rationale, so that I understand why decisions were made.

#### Acceptance Criteria

1. THE `/docs/03-arquitectura-tecnica.md` file SHALL document:
   - Separation of concerns (Bedrock for interpretation, Lambda for calculations)
   - Choice of AWS services (Lambda, API Gateway, DynamoDB, Bedrock)
   - Data flow diagrams for key scenarios (discount simulation, natural language query)
   - Security model (IAM permissions, data privacy)
   - Scaling considerations

2. WHERE design tradeoffs were made, THE documentation SHALL explain the tradeoff and rationale (e.g., "Bedrock explanation is optional to maintain function without AI")

3. WHEN a developer reads the architecture document, THEY SHALL understand:
   - How the system is organized
   - Why Lambda vs. other compute options
   - How data flows through the system
   - Where external dependencies (Bedrock) are used

4. THE documentation SHALL include code examples for key patterns (e.g., calling Bedrock, writing to DynamoDB)

---

## Special Sections

### Parser/Serializer Requirements

The system includes critical JSON data contracts that must maintain round-trip integrity:

**Requirement 40.A: Product Schema Serialization**

**User Story:** As a developer, I want serialized products to deserialize correctly, so that data round-trips do not corrupt business data.

#### Acceptance Criteria

1. WHEN a product is serialized to JSON and deserialized, ALL numeric and string fields SHALL match the original values exactly

2. FOR any valid Product object created by the system, applying serialize → deserialize → serialize SHALL produce identical JSON

3. WHEN storing a product in DynamoDB and retrieving it, THE retrieved product SHALL be semantically equivalent to the stored version (same productId, price, costs, commissions)

**Requirement 40.B: Result Contract Serialization**

**User Story:** As a developer, I want Result_Contracts to be reliably formatted, so that the frontend can parse them consistently.

#### Acceptance Criteria

1. EVERY Result_Contract returned by the backend SHALL conform to the JSON schema:
   - base object with price, cost, profit, marginPercent
   - scenario object with price, cost, profit, marginPercent
   - classification enum (profitable, profitable_reduced_margin, unprofitable)
   - delta object with profitPerUnit, marginPoints
   - formulaVersion string

2. WHEN the frontend receives a Result_Contract, THE frontend parser SHALL validate the structure and reject malformed responses

3. FOR any scenario calculation, the Result_Contract SHALL be serializable to JSON and deserializable without data loss

---

## Acceptance Criteria Classification

### Property-Based Test Candidates

1. **RF-02 Cost Calculation**: Deterministic formula → property test
   - Identical inputs produce identical outputs
   - Cost never exceeds sum of components
   
2. **RF-03 Margin Calculation**: Deterministic formula → property test
   - Margin_percent is always between 0 and positive infinity (conceptually)
   - Formula is mathematically sound

3. **RF-05 Discount Simulation**: Deterministic formula → property test
   - Discount 0% yields original scenario
   - Discount 100% yields price of 0
   - Profit always decreases or stays same with discount

4. **RF-06 2x1 Simulation**: Deterministic formula → property test
   - Revenue per transaction equals single unit price
   - Cost per transaction equals double unit cost
   - Margin for 2x1 is deterministic and repeatable

5. **RF-07 Target Margin Calculation**: Deterministic formula → property test
   - Calculated price, when used in margin formula, yields target margin
   - Round-trip: calculate price for target → apply price → recalculate margin

6. **RF-33 Input Validation**: Edge case property test
   - Valid inputs always pass validation
   - Invalid inputs always fail consistently
   - Boundary values (0, 100, max integer) handled correctly

7. **RF-34 Deterministic Calculation Verification**: Meta-property test
   - Multiple calls with same input yield same output
   - No random variance in financial calculations

### Integration Test Candidates

1. **RF-04 Natural Language Scenario Interpretation**: External service (Bedrock) → integration test
   - Test with 2–3 representative queries
   - Mock Bedrock in unit tests; real integration test with Bedrock

2. **RF-01 Product Data Model**: DynamoDB round-trip → integration test
   - Create product → retrieve product → verify fields match

3. **RF-17 DynamoDB Data Persistence**: External service → integration test
   - Write product to DynamoDB → retrieve → verify persistence

4. **RF-11 Result Explanation via Bedrock**: External service → integration test
   - Calculate result → send to Bedrock → verify explanation format

### Example-Based Unit Test Candidates

1. **RF-13–16 API Endpoints**: Structure and validation → unit tests with mocks
   - Endpoint routing, parameter extraction, error responses
   - 2–3 representative examples per endpoint

2. **RF-23–25 Frontend Features**: UI logic and state → unit tests with mock API
   - Form validation, result rendering, error display
   - 2–3 representative user flows

3. **RF-36 Security - Input Sanitization**: Validation logic → unit tests
   - Valid input passes, invalid input rejects
   - Edge cases (empty string, max length, special characters)

