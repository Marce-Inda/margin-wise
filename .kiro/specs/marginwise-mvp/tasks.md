# Implementation Plan: MarginWise MVP

## Overview

This document outlines the implementation tasks for the MarginWise MVP, organized into 6 phases: Backend Core, Backend Integration, Frontend UI, Infrastructure, Testing & Quality, and Documentation & Deployment. Each task includes clear acceptance criteria, complexity estimation, dependencies, and affected files.

The implementation follows the design and requirements documents, with a focus on:
- **Deterministic financial calculations** in Lambda (testable, repeatable)
- **Natural language interpretation** via Bedrock (gracefully degradable)
- **Accessible, responsive frontend** (WCAG AA compliant)
- **Infrastructure as Code** (SAM template for reproducible deployment)

---

## Phase 1: Backend Core (Pricing Engine, Formulas, Validation)

### 1. Set up Backend Project Structure

- [x] 1.1 Create directory structure for backend/
  - Create `backend/src/handlers/`, `backend/src/lib/`, `backend/src/config/`
  - Create `backend/tests/unit/`, `backend/tests/integration/`
  - Initialize `package.json` with dependencies (aws-sdk, decimal.js for precision)
  - Create `.gitignore` and `README.md`
  - _Requirements: RNF-01 (Exactness), RNF-02 (Traceability)_

### 2. Implement Core Pricing Engine

- [x] 2.1 Create `src/lib/pricingEngine.js` with deterministic calculation functions
  - Implement `calculateCostBase(product)` - sum of three cost components
  - Implement `calculateCommission(price, commissionPercent, commissionFixed)` - commission logic
  - Implement `calculateCostTotal(costBase, commission)` - total cost per unit
  - Implement `calculateProfit(price, costTotal)` - profit calculation
  - Implement `calculateMarginPercent(profit, price)` - margin as percentage
  - Use `decimal.js` or native BigInt for fixed-point arithmetic
  - _Requirements: RF-02, RF-03, RNF-01_

- [x] 2.2 Create `src/lib/formulas.js` with scenario-specific calculations
  - Implement `applyDiscount(basePrice, discountPercent)` - discount formula
  - Implement `simulate2x1Promotion(product)` - two-for-one logic
  - Implement `simulateCombo(products, quantities, comboDiscount)` - combo bundling
  - Implement `findTargetPrice(product, targetMarginPercent)` - inverse calculation
  - Each function returns structured scenario object matching Result_Contract
  - _Requirements: RF-05, RF-06, RF-07, RNF-02_

- [x] 2.3 Create `src/lib/validation.js` with input validation
  - Implement `validateProduct(product)` - check all required fields, types, ranges
  - Implement `validateDiscount(discountPercent)` - check 0-100% range
  - Implement `validateTargetMargin(targetMarginPercent)` - check 0-100% range
  - Implement `validateCommissionPercent(value)` - check 0-100% range
  - Implement `validateQuantity(value)` - check positive integers
  - Return structured error with field name and reason
  - _Requirements: Req-1 AC-3, Req-5 AC-2, Req-6 AC-3, RF-04_

- [x] 2.4 Create `src/lib/rentabilityClassifier.js` with classification logic
  - Implement `classifyRentability(marginPercent, thresholds)` - three-tier classification
  - Load thresholds from environment (safe=40%, caution=20% defaults)
  - Return classification enum: "profitable", "profitable_reduced_margin", "unprofitable"
  - _Requirements: RF-08, Req-9 AC-1_

- [x] 2.5 Create `src/lib/formatters.js` with output formatting
  - Implement `formatCurrency(value, currency)` - format to 2 decimal places
  - Implement `formatPercent(value)` - format to 1 decimal place
  - Implement `createResultContract(base, scenario, delta, classification)` - structured JSON
  - Ensure Result_Contract includes formulaVersion, timestamp, thresholdsUsed
  - _Requirements: RF-03, Req-3 AC-5, RNF-02_

### 3. Create Test Data and Constants

- [x] 3.1 Create `src/config/constants.js` with business constants
  - Define demo products (cafe_mediano, medialuna, cortado)
  - Define default rentability thresholds (safe: 40, caution: 20)
  - Define allowed promotion types: ["simple_discount", "2x1", "combo", "target_margin"]
  - Define currency default: "ARS"
  - _Requirements: Req-1 AC-2, RF-08_

- [x] 3.2 Create `src/config/env.js` for environment variable loading
  - Load and validate: BEDROCK_MODEL_ID, DYNAMODB_TABLE_NAME, AWS_REGION
  - Load and validate: RENTABILITY_THRESHOLD_SAFE, RENTABILITY_THRESHOLD_CAUTION
  - Load and validate: FRONTEND_URL (for CORS)
  - Provide sensible defaults; throw error if required vars missing
  - _Requirements: Req-9 AC-2, Req-9 AC-3_

---

## Phase 2: Backend Integration (Lambda Handlers, DynamoDB, Bedrock)

### 4. Implement DynamoDB Integration

- [x] 4.1 Create `src/lib/dynamodbClient.js` for database operations
  - Implement `loadProduct(productId)` - query and return single product
  - Implement `listProducts(filter)` - query all products with optional filter
  - Implement `createProduct(product)` - put item with validation
  - Implement `saveScenario(scenario)` - optional: store for history
  - Handle DynamoDB errors (timeout, capacity exceeded) gracefully
  - Cache products in memory for 60 seconds (optional optimization)
  - _Requirements: RF-01, Req-17_

- [x] 4.2 Create `backend/template.yaml` - AWS SAM template for infrastructure
  - Define DynamoDB table: `marginwise-products-mvp` with productId as partition key
  - Define DynamoDB table: `marginwise-scenarios-mvp` with scenarioId as partition key
  - Define DynamoDB table: `marginwise-config-mvp` for thresholds and config
  - Add on-demand billing mode for tables
  - Add TTL for scenarios table (30 days)
  - Create API Gateway resource and methods
  - Create IAM roles with least-privilege for Lambda functions
  - _Requirements: RNF-01, Req-17 AC-6, Req-14 AC-7_

### 5. Implement Bedrock Integration

- [x] 5.1 Create `src/lib/bedrockClient.js` for Bedrock API calls
  - Implement `interpretQuery(query, context)` - send to Bedrock with system prompt
  - Implement `explainResult(result, options)` - generate natural language explanation
  - Implement `callBedrock(systemPrompt, userMessage)` - base API call with retry logic
  - Add exponential backoff for retries (3 attempts, 1-4-8 second delays)
  - Add 30-second timeout with graceful error handling
  - Validate Bedrock response schema before returning
  - Log performance metrics to CloudWatch
  - _Requirements: RF-04, RF-10, Req-11, Req-15, Req-16_

- [x] 5.2 Create system prompts for Bedrock integration
  - Create interpretQuery prompt: Extract intent, productId, discountPercent, etc.
  - Create explainResult prompt: Explain margin, profit delta, provide recommendation
  - Define allowed intent types and validation rules
  - Define confidence threshold (≥80% for auto-proceed, <80% request clarification)
  - Document prompt versioning for future iterations
  - _Requirements: RF-04 AC-1, RF-10 AC-3, Req-11 AC-3_

### 6. Implement Lambda Handlers

- [x] 6.1 Create `src/handlers/listProductsHandler.js`
  - Parse event.body for filter parameter ("all", "demo", "custom")
  - Call dynamodbClient.listProducts(filter)
  - Pre-calculate baseMargin for display using pricingEngine
  - Return 200 with products array
  - Return 503 if DynamoDB times out; fall back to demo products
  - _Requirements: RF-01, Req-13 AC-1_

- [x] 6.2 Create `src/handlers/createProductHandler.js`
  - Parse and validate request body using validation.js
  - Generate kebab-case productId from name if not provided
  - Call dynamodbClient.createProduct()
  - Return 201 with created product if success
  - Return 400 with field-level errors if validation fails
  - Return 409 if productId already exists
  - _Requirements: RF-01, Req-1 AC-4, Req-13 AC-3_

- [x] 6.3 Create `src/handlers/calculateMarginHandler.js`
  - Parse event.body: productId, discountPercent, targetMarginPercent, quantity, promotionType
  - Load product from DynamoDB
  - Validate inputs (discount 0-100%, quantity ≥1, promotion type in allowed list)
  - Call pricingEngine and formulas functions to build base and scenario
  - Classify using rentabilityClassifier
  - Return Result_Contract with classification, delta, formulaVersion, timestamp
  - _Requirements: RF-02, RF-03, RF-05, Req-5, Req-3 AC-4_

- [x] 6.4 Create `src/handlers/simulatePromotionHandler.js`
  - Handle 2x1 promotion: Parse productId, call formulas.simulate2x1Promotion()
  - Handle combo: Parse productIds array, quantities, call formulas.simulateCombo()
  - Handle commission change: Recalculate with new commission rate
  - Return Result_Contract for each promotion type
  - Return 404 if any productId missing; return 400 if invalid parameters
  - Include promotionMetrics and breakEvenAnalysis if applicable
  - _Requirements: RF-06, RF-07, Req-6, Req-7, Req-14 AC-2_

- [x] 6.5 Create `src/handlers/interpretScenarioHandler.js`
  - Parse event.body: query text, optional context (lastProductId)
  - Call bedrockClient.interpretQuery(query, context)
  - Validate Bedrock response: check intent in allowed list, check confidence
  - If clarificationNeeded=true: Return clarification request with product list
  - If valid: Call calculateMarginHandler with extracted parameters
  - Optionally call explainResult to add explanation to response
  - Return full response with interpretation, result, explanation
  - _Requirements: RF-04, Req-4, Req-15_

- [x] 6.6 Create `src/handlers/explainResultHandler.js`
  - Parse event.body: Result_Contract, optional tone ("professional"/"casual")
  - Validate Result_Contract has required fields
  - Call bedrockClient.explainResult()
  - Return explanation text with status 200
  - Return 503 if Bedrock fails; return 400 if Result_Contract invalid
  - _Requirements: RF-10, Req-11, Req-16_

### 7. Create Error Handling and Logging

- [x] 7.1 Create `src/lib/errorHandler.js` with centralized error handling
  - Define error classes: ValidationError, BedrockError, DynamoDBError
  - Implement formatErrorResponse(error, statusCode) - return structured JSON
  - Implement logging with CloudWatch context (request ID, trace)
  - DO NOT log: pricing details, full query context, sensitive business data
  - DO log: error code, function name, request ID, timestamp
  - _Requirements: RNF-04, RNF-05_

- [x] 7.2 Add error handling to all handlers
  - Wrap all handler logic in try-catch blocks
  - Return appropriate HTTP status codes (400, 404, 503, 500)
  - Include structured error responses with error code and message
  - Log errors with CloudWatch using errorHandler
  - Distinguish between Bedrock unavailability (503) and other errors
  - _Requirements: RNF-04, RNF-05_

---

## Phase 3: Frontend UI (Components, Accessibility, Forms)

### 8. Create Frontend Project Structure

- [x] 8.1 Create frontend directory structure and configuration
  - Create `frontend/src/`, `frontend/src/css/`, `frontend/src/js/`, `frontend/src/data/`
  - Initialize `package.json` with build tools (optional: Webpack, or plain JS)
  - Create `frontend/tests/` directory with test setup
  - Create `.gitignore`, `README.md`, `.env.example`
  - _Requirements: Req-18 AC-1, Req-19_

### 9. Build Accessible HTML & CSS

- [x] 9.1 Create `frontend/src/index.html` - semantic HTML5 structure
  - Use semantic tags: `<header>`, `<main>`, `<section>`, `<form>`, `<fieldset>`, `<legend>`
  - Create product selector with accessible radio buttons or dropdown
  - Create scenario input form with text input and submit button
  - Create results section with ARIA live regions (`aria-live="assertive"`)
  - Create comparison table with `<table>`, `<thead>`, `<tbody>`, `<th>`, `<td>`
  - Create accessibility skip link to main content
  - Create fallback form for Bedrock unavailability (hidden by default)
  - _Requirements: Req-12 AC-2, Req-18 AC-1, RF-04_

- [x] 9.2 Create `frontend/src/css/variables.css` - design tokens
  - Define color palette: primary, secondary, success, warning, error
  - Define accessible color contrast (≥4.5:1 for text)
  - Define typography: font family, sizes, weights
  - Define spacing scale: base unit 8px, derived (8, 16, 24, 32...)
  - Define touch target minimum: 44px × 44px
  - Define focus indicator: visible outline or box-shadow
  - _Requirements: Req-12 AC-3, Req-12 AC-4, Req-18 AC-4_

- [x] 9.3 Create `frontend/src/css/main.css` - responsive component styles
  - Style form inputs with visible labels, focus indicators
  - Style buttons with touch-friendly sizing (≥44px)
  - Style results table: responsive, readable on mobile
  - Style classification badge: color + icon (✓, ⚠, ✗)
  - Create mobile-first responsive layouts using Flexbox/Grid
  - Support viewports: 320px (mobile), 768px (tablet), 1024px+ (desktop)
  - Support text zoom to 200% without horizontal scroll
  - _Requirements: Req-12 AC-1, Req-12 AC-3, Req-18 AC-2, Req-18 AC-3_

- [x] 9.4 Create `frontend/src/css/accessibility.css` - WCAG AA compliance utilities
  - Define focus indicators with visible outline (≥2px, high contrast)
  - Define skip link styling (visible on focus)
  - Define error message styling (color + text, not icon-only)
  - Define reduced-motion support (`prefers-reduced-motion`)
  - Ensure color contrast checker utilities for validation
  - _Requirements: Req-12 AC-1, Req-12 AC-3, Req-12 AC-5_

### 10. Implement Frontend API Client

- [ ] 10.1 Create `frontend/src/js/api.js` - HTTP client for Lambda endpoints
  - Implement APIClient class with constructor(baseUrl)
  - Implement `listProducts()` - GET /api/products/list
  - Implement `createProduct(productData)` - POST /api/products/create
  - Implement `calculateMargin(productId, params)` - POST /api/margin/calculate
  - Implement `interpretScenario(query)` - POST /api/scenario/interpret
  - Implement `explainResult(result)` - POST /api/result/explain
  - Implement error mapping: network errors, timeouts, Bedrock unavailable
  - Generate and send X-Request-ID header for tracing
  - _Requirements: RF-01, RF-04, RF-05, Req-13, Req-14, Req-15, Req-16_

- [ ] 10.2 Create `frontend/src/js/formatter.js` - currency and number formatting
  - Implement `formatCurrency(value, currency)` - format 2500 as "$ 2.500,00" or "ARS 2,500"
  - Implement `formatPercent(value, decimals)` - format 46.5 as "46.5%"
  - Implement `formatDelta(value)` - show +/- with color indication
  - Implement `formatTableRow(metric, baseValue, scenarioValue, deltaValue)` - table formatting
  - Support ARS (Argentine Peso) as default; localize decimals/thousands separators
  - _Requirements: Req-3 AC-5, RF-03_

### 11. Implement Frontend UI Controller

- [ ] 11.1 Create `frontend/src/js/ui.js` - DOM rendering and manipulation
  - Implement UIController class with constructor()
  - Implement `renderProductSelector(products)` - populate product list with accessible controls
  - Implement `renderResults(result)` - display comparison table, classification badge, delta
  - Implement `renderClassificationBadge(classification)` - show ✓/⚠/✗ with color and text
  - Implement `renderComparisonTable(result)` - table with price, cost, profit, margin
  - Implement `renderExplanation(explanation)` - format Bedrock explanation for display
  - Implement `showFormFallback()` - reveal form-based scenario input if Bedrock unavailable
  - Implement `showError(message, fieldName)` - display error with aria-describedby
  - Implement `focusResults()` - programmatic focus for screen reader announcement
  - _Requirements: Req-9, Req-10, Req-11, Req-12 AC-5, Req-12 AC-6_

- [ ] 11.2 Create `frontend/src/js/accessibility.js` - accessibility utilities
  - Implement `announceToScreenReader(message, polite)` - use aria-live regions
  - Implement `linkErrorToField(fieldId, errorId)` - set aria-describedby
  - Implement `markFieldInvalid(fieldId, isInvalid)` - set aria-invalid
  - Implement `createAriaLabel(element, label)` - add descriptive labels to custom controls
  - Implement `setFocusManagement(container, initialFocus)` - manage keyboard focus
  - _Requirements: Req-12 AC-5, Req-12 AC-6, Req-12 AC-7_

### 12. Implement Main Application Logic

- [ ] 12.1 Create `frontend/src/js/app.js` - orchestration and event handling
  - Implement MarginWiseApp class with constructor()
  - Implement `init()` - load products, attach event listeners on DOMContentLoaded
  - Implement `loadProducts()` - call apiClient.listProducts(), render selector
  - Implement `handleScenarioQuery(query)` - call interpretScenario, display results
  - Implement `handleProductSelect(productId)` - set current product, enable scenario input
  - Implement `handleFormBasedScenario(formData)` - manual form submission (fallback for Bedrock)
  - Implement event listeners: form submit, button clicks, keyboard shortcuts
  - Implement loading state management (show spinner, disable buttons)
  - Implement error state recovery (clear previous results, show error, offer retry)
  - _Requirements: RF-01, RF-04, RF-05, RNF-04_

### 13. Create Fallback Product Data

- [ ] 13.1 Create `frontend/src/data/products.json` - embedded demo data
  - Include 3 synthetic coffee shop products:
    - cafe_mediano (medium coffee)
    - medialuna (croissant)
    - cortado (small coffee)
  - Each product includes: name, price, costInsumos, costEmpaque, costOperativo, commission fields
  - Products should have realistic margins (40-60%)
  - Use as fallback if DynamoDB unreachable
  - _Requirements: Req-1 AC-2, RF-01, RNF-04_

---

## Phase 4: Infrastructure (SAM Template, Deployment Scripts)

### 14. Create Deployment Infrastructure

- [ ] 14.1 Complete `backend/template.yaml` - full AWS SAM configuration
  - Define all Lambda functions as ServerlessFunction resources
  - Define API Gateway with CORS enabled for FRONTEND_URL
  - Define DynamoDB tables with on-demand billing
  - Define IAM roles with least-privilege permissions
  - Define environment variables for all functions
  - Add CloudWatch logging configuration for all functions
  - Add CloudWatch alarms for error rate and duration
  - Document all resource ARNs for reference
  - _Requirements: Req-17 AC-6, RNF-01_

- [ ] 14.2 Create `scripts/deploy-backend.sh` - backend deployment script
  - Build backend: npm install, npm run build (if applicable)
  - Validate SAM template: sam validate
  - Deploy SAM: sam deploy --guided or with parameters
  - Output API Gateway endpoint URL
  - Set environment variables from .env file
  - Verify deployment: test endpoint connectivity
  - Create .env.deployed file with deployed resources
  - _Requirements: Req-17 AC-6_

- [ ] 14.3 Create `scripts/deploy-frontend.sh` - frontend deployment script
  - Build frontend assets
  - Set API_BASE_URL environment variable from deployment
  - Deploy to S3: aws s3 sync frontend/dist s3://bucket-name
  - Invalidate CloudFront cache if using CloudFront
  - Output frontend URL
  - Verify deployment: check health endpoint
  - _Requirements: Req-19 AC-2_

- [ ] 14.4 Create `scripts/load-test-data.sh` - populate DynamoDB with demo data
  - Load 3 demo products into marginwise-products-mvp table
  - Load rentability thresholds into marginwise-config-mvp table
  - Verify data loaded successfully
  - Create sample scenarios for testing (optional)
  - _Requirements: RF-01, Req-1 AC-2_

### 15. Create Configuration and Documentation

- [ ] 15.1 Create `.env.example` - environment variable template
  - AWS_REGION (e.g., us-east-1)
  - DYNAMODB_TABLE_NAME (e.g., marginwise-products-mvp)
  - BEDROCK_MODEL_ID (e.g., claude-3-haiku)
  - FRONTEND_URL (for CORS)
  - RENTABILITY_THRESHOLD_SAFE (default 40)
  - RENTABILITY_THRESHOLD_CAUTION (default 20)
  - API_BASE_URL (deployed API Gateway endpoint)
  - _Requirements: Req-9 AC-2, Req-9 AC-3_

- [ ] 15.2 Create `backend/README.md` - backend setup and deployment guide
  - Local development setup: sam local start-api
  - Running tests: npm test
  - Deployment steps: sam deploy
  - Environment variables and defaults
  - Troubleshooting common issues
  - Architecture overview and function descriptions
  - _Requirements: RNF-01_

- [ ] 15.3 Create `frontend/README.md` - frontend setup guide
  - Local development setup: npm run dev or python -m http.server
  - Running tests: npm test
  - Deployment steps: npm run build && scripts/deploy-frontend.sh
  - Build and cache-busting strategy
  - Accessibility testing guidance
  - _Requirements: Req-12, Req-18_

---

## Phase 5: Testing & Quality (Unit Tests, Integration Tests, E2E)

### 16. Implement Backend Unit Tests

- [ ] 16.1 Create unit tests for `pricingEngine.js`
  - Test `calculateCostBase()` with various cost combinations
  - Test `calculateCommission()` with percent and fixed commission
  - Test `calculateCostTotal()` with commission combinations
  - Test `calculateProfit()` with positive and negative margins
  - Test `calculateMarginPercent()` with normal and edge cases
  - Test precision: same inputs always produce same outputs (determinism)
  - Test rounding: intermediate calculations vs. displayed values
  - _Requirements: RNF-01, RF-02, Req-2 AC-4_

- [ ] 16.2 Create unit tests for `formulas.js`
  - Test `applyDiscount()` with 0%, 50%, 100% discounts
  - Test `simulate2x1Promotion()` with various product costs
  - Test `simulateCombo()` with multiple products and quantities
  - Test `findTargetPrice()` with 40% margin target
  - Test edge cases: 0% margin, 100% margin (should error)
  - Test Result_Contract structure matches schema
  - _Requirements: RF-05, RF-06, RF-07, Req-5, Req-6, Req-7_

- [ ] 16.3 Create unit tests for `validation.js`
  - Test `validateProduct()` with valid and invalid products
  - Test `validateDiscount()` with -10%, 0%, 50%, 100%, 150%
  - Test `validateTargetMargin()` with 0%, 50%, 100%
  - Test error messages include field name and constraint
  - Test all validation functions return structured errors
  - _Requirements: Req-1 AC-3, RF-04, Req-4 AC-3_

- [ ] 16.4 Create unit tests for `rentabilityClassifier.js`
  - Test classification at thresholds: 19%, 20%, 39%, 40%, 41%
  - Test boundary condition: exactly 40% → "profitable" (not reduced)
  - Test with custom thresholds
  - Test error handling for invalid input
  - _Requirements: RF-08, Req-9 AC-1, Req-9 AC-4_

- [ ] 16.5 Create unit tests for `formatters.js`
  - Test `formatCurrency()` for ARS with various amounts
  - Test `formatPercent()` for 1, 1.5, 46.789 decimals
  - Test `createResultContract()` structure and required fields
  - Test formula version and timestamp included
  - Test threshold values included in output
  - _Requirements: RF-03, Req-3 AC-5, RNF-02_

### 17. Implement Backend Integration Tests

- [ ] 17.1 Create integration tests for DynamoDB operations
  - Test `loadProduct()` retrieves correct product
  - Test `listProducts()` returns all products
  - Test `createProduct()` stores and retrieves product
  - Test product validation on create fails appropriately
  - Test TTL for scenario table (optional)
  - Use DynamoDB Local for testing
  - _Requirements: RF-01, Req-17_

- [ ] 17.2 Create integration tests for Lambda handlers
  - Test `calculateMarginHandler` end-to-end
  - Test `simulatePromotionHandler` for 2x1 and combo
  - Test error handling and status codes
  - Test response structure matches Result_Contract
  - Test CloudWatch logging
  - Use SAM local testing or mocked DynamoDB
  - _Requirements: Req-14, Req-5, Req-6_

- [ ] 17.3 Create integration tests for Bedrock integration (mocked)
  - Mock Bedrock API responses
  - Test `interpretQuery()` parsing and schema validation
  - Test `explainResult()` response formatting
  - Test timeout handling (Bedrock unavailable)
  - Test retry logic with exponential backoff
  - _Requirements: RF-04, RF-10, Req-15, Req-16_

### 18. Implement Frontend Unit Tests

- [ ] 18.1 Create tests for `formatter.js`
  - Test `formatCurrency()` for various amounts
  - Test `formatPercent()` for decimal places
  - Test `formatDelta()` for positive and negative changes
  - _Requirements: Req-3 AC-5_

- [ ] 18.2 Create tests for `api.js`
  - Test APIClient initialization
  - Test request methods return correct endpoints
  - Test error mapping for 400, 404, 503, 500
  - Test request ID generation and transmission
  - Mock fetch API for testing
  - _Requirements: Req-13, Req-14, Req-15, Req-16_

- [ ] 18.3 Create tests for `ui.js`
  - Test `renderProductSelector()` creates correct DOM
  - Test `renderResults()` displays comparison table
  - Test `renderClassificationBadge()` with all three classifications
  - Test `showFormFallback()` reveals fallback form
  - Test `showError()` links error to field via aria-describedby
  - Use jsdom or similar for DOM testing
  - _Requirements: Req-9, Req-10, Req-12_

### 19. Create Accessibility Testing

- [ ] 19.1 Manual accessibility verification
  - Test keyboard navigation: Tab through all controls, can reach all elements
  - Test screen reader: Verify announcements, labels, roles
  - Test focus indicators: Visible at 2px+ contrast ≥4.5:1
  - Test color contrast: All text ≥4.5:1 (automated tool: axe, WAVE)
  - Test zoom: 200% zoom doesn't break layout or cause horizontal scroll
  - _Requirements: Req-12 AC-1 through AC-10_

- [ ] 19.2 Document accessibility testing results
  - Create accessibility test report
  - Document any deviations from WCAG AA
  - Document manual testing procedures
  - Create checklist for future accessibility reviews
  - _Requirements: Req-12_

---

## Phase 6: Documentation & Deployment

### 20. Create Project Documentation

- [ ] 20.1 Create `README.md` - project root overview
  - Project description and MVP scope
  - Technology stack summary
  - Quick start guide (clone, build, deploy)
  - Directory structure overview
  - Links to docs/ and individual READMEs
  - Local development setup
  - Deployment instructions
  - _Requirements: RNF-01_

- [ ] 20.2 Update `backend/README.md` - final backend documentation
  - Backend architecture overview
  - Local development: sam local start-api
  - Testing: npm test
  - Deployment: sam deploy
  - Troubleshooting common issues
  - Lambda function descriptions
  - Environment variables
  - _Requirements: RNF-01_

- [ ] 20.3 Update `frontend/README.md` - final frontend documentation
  - Frontend architecture overview
  - Local development setup
  - Testing: npm test
  - Build process and cache busting
  - Deployment: npm run build
  - Accessibility testing procedures
  - _Requirements: Req-12, Req-18_

### 21. Create Deployment Guide and Runbook

- [ ] 21.1 Create `docs/DEPLOYMENT.md` - step-by-step deployment guide
  - Prerequisites: AWS account, SAM CLI, Node.js version
  - Create S3 bucket and CloudFront distribution
  - Deploy backend: sam deploy
  - Load test data: scripts/load-test-data.sh
  - Deploy frontend: scripts/deploy-frontend.sh
  - Verify deployment: test endpoints
  - Rollback procedures (if needed)
  - Cost estimation
  - _Requirements: RNF-01_

- [ ] 21.2 Create `docs/TROUBLESHOOTING.md` - operational runbook
  - Common errors and solutions
  - CloudWatch log inspection
  - DynamoDB query tools
  - Bedrock testing (manual query)
  - Performance tuning
  - Scaling considerations
  - Monitoring and alerting setup
  - _Requirements: RNF-01_

### 22. Final Verification and Launch Preparation

- [ ] 22.1 End-to-end system test
  - Verify all Lambda handlers respond correctly
  - Verify DynamoDB connectivity and data persistence
  - Verify Bedrock integration (or graceful degradation)
  - Verify frontend loads and communicates with API
  - Verify accessibility (keyboard, screen reader, contrast)
  - Test on multiple browsers and devices
  - Ensure all error paths return appropriate responses
  - _Requirements: RF-01 through RF-10, Req-1 through Req-16_

- [ ] 22.2 Performance and cost verification
  - Measure Lambda cold start time
  - Measure API response time (excluding Bedrock)
  - Verify DynamoDB on-demand billing
  - Estimate monthly costs
  - Document performance baseline
  - _Requirements: RNF-03_

- [ ] 22.3 Security and compliance checklist
  - Verify no hardcoded credentials in code
  - Verify IAM roles follow least-privilege principle
  - Verify CORS configuration correct
  - Verify CloudWatch logging without sensitive data
  - Verify .env files in .gitignore
  - _Requirements: RNF-01_

- [ ] 22.4 Create launch checklist
  - All acceptance criteria met
  - All tests passing
  - Documentation complete
  - Deployment scripts tested
  - Accessibility verified
  - Performance baseline recorded
  - Monitoring and alerting configured
  - Team training completed (if applicable)
  - _Requirements: RF-01 through RF-10_

---

## Notes

- **Testing Strategy**: This MVP prioritizes deterministic unit tests for pricing formulas (critical correctness). Integration tests cover API contracts. Frontend tests use mocked API responses. Manual accessibility testing is essential due to WCAG requirements.

- **Bedrock Degradation**: All frontend features must work without Bedrock. If interpret-scenario fails, the form-based fallback provides access to all core calculations.

- **Deployment Automation**: Scripts are essential for reproducibility. Manual S3/CloudFront setup should be documented as a one-time cost; SAM handles Lambda/API Gateway/DynamoDB fully.

- **Code Organization**: Thin Lambda handlers delegate to business logic in `/src/lib/`. This separation improves testability and reusability. Each function has a single responsibility.

- **Monitoring and Cost**: On-demand DynamoDB and Lambda reduce operational overhead for MVP. Monitor CloudWatch metrics for unexpected costs or performance degradation. Add budget alerts in AWS Billing.

- **Future Enhancements**: Documentation suggests CSV import, sales history, and multi-currency. These are explicitly out of scope for this MVP but are referenced in architecture decisions.

---

## Task Dependency Graph

```json
{
  "waves": [
    {
      "id": 0,
      "tasks": ["1.1", "8.1"],
      "description": "Project initialization (backend and frontend structure)"
    },
    {
      "id": 1,
      "tasks": ["2.1", "2.2", "2.3", "2.4", "2.5", "3.1", "3.2"],
      "description": "Core business logic, formulas, and constants"
    },
    {
      "id": 2,
      "tasks": ["4.1", "4.2", "5.1", "5.2"],
      "description": "Infrastructure and third-party integrations (DynamoDB, Bedrock, SAM)"
    },
    {
      "id": 3,
      "tasks": ["6.1", "6.2", "6.3", "6.4", "6.5", "6.6"],
      "description": "Lambda handlers (depend on formulas and integrations)"
    },
    {
      "id": 4,
      "tasks": ["7.1", "7.2"],
      "description": "Error handling and logging (complete handlers)"
    },
    {
      "id": 5,
      "tasks": ["9.1", "9.2", "9.3", "9.4"],
      "description": "Frontend HTML and CSS (accessible structure and styling)"
    },
    {
      "id": 6,
      "tasks": ["10.1", "10.2"],
      "description": "Frontend API client and formatters (depend on backend contracts)"
    },
    {
      "id": 7,
      "tasks": ["11.1", "11.2", "13.1"],
      "description": "Frontend UI components and fallback data"
    },
    {
      "id": 8,
      "tasks": ["12.1"],
      "description": "Frontend application orchestration (depends on API and UI)"
    },
    {
      "id": 9,
      "tasks": ["14.1", "14.2", "14.3", "14.4"],
      "description": "Deployment infrastructure and scripts"
    },
    {
      "id": 10,
      "tasks": ["15.1", "15.2", "15.3"],
      "description": "Configuration and documentation"
    },
    {
      "id": 11,
      "tasks": ["16.1", "16.2", "16.3", "16.4", "16.5"],
      "description": "Backend unit tests (after business logic complete)"
    },
    {
      "id": 12,
      "tasks": ["17.1", "17.2", "17.3"],
      "description": "Backend integration tests (after handlers complete)"
    },
    {
      "id": 13,
      "tasks": ["18.1", "18.2", "18.3"],
      "description": "Frontend unit tests (after UI components complete)"
    },
    {
      "id": 14,
      "tasks": ["19.1", "19.2"],
      "description": "Accessibility testing and documentation"
    },
    {
      "id": 15,
      "tasks": ["20.1", "20.2", "20.3"],
      "description": "Project documentation"
    },
    {
      "id": 16,
      "tasks": ["21.1", "21.2"],
      "description": "Deployment guide and runbook"
    },
    {
      "id": 17,
      "tasks": ["22.1", "22.2", "22.3", "22.4"],
      "description": "Final verification and launch preparation"
    }
  ]
}
```

---

## Implementation Complete

This tasks document is now ready for execution. Each task is designed to build incrementally on previous work, with clear requirements traceability and acceptance criteria. The dependency graph ensures parallel execution opportunities while maintaining logical dependencies.

To begin:
1. Open `tasks.md` in your editor
2. Click "Start task" next to task item 1.1
3. Follow the requirements and acceptance criteria
4. Proceed through the dependency waves to maximize parallelization
