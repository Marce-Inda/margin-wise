# End-to-End Test Report — MarginWise MVP
**Task:** 27.1 — End-to-end system test  
**Date:** 2026-12-13  
**Executed by:** Automated + manual audit  
**Workspace:** `/home/marce-i/Documentos/proyectos/margin-wise`

---

## Summary

| Category | Tests | Passed | Failed | Status |
|---|---|---|---|---|
| Backend unit tests | 749 | 749 | 0 | ✅ |
| Backend integration tests | 134 | 134 | 0 | ✅ |
| Frontend unit tests | 168 | 168 | 0 | ✅ |
| New E2E test suite (task 27.1) | 135 | 135 | 0 | ✅ |
| **Total automated** | **1,186** | **1,186** | **0** | ✅ |
| Manual/live-AWS checks | 8 areas | — | — | 📋 Documented |

---

## What Was Verified (Automated)

### Section 1 — Core Pricing Engine (RF-02, RF-03, Req-2)

| Check | Result |
|---|---|
| `cafe_mediano`: costBase=1350, commission=0, costTotal=1350, profit=1150, margin=46% | ✅ |
| Zero costs produce zero base | ✅ |
| Commission: percent-only, fixed-only, combined | ✅ |
| Negative profit when price < cost (Req-2 AC-6) | ✅ |
| Throws for price ≤ 0 (Req-2 AC-5) | ✅ |
| Determinism: 3 consecutive calls → identical output | ✅ |

### Section 2 — Scenario Formulas (RF-05 through RF-08)

| Check | Result |
|---|---|
| 20% discount on café mediano → price=2000, margin=32.5%, `profitable_reduced_margin` | ✅ |
| 0% discount preserves original price | ✅ |
| 100% discount → price=0 | ✅ |
| Out-of-range discount (>100%, <0%) → error | ✅ |
| Result_Contract has all required fields (formulaVersion, timestamp, thresholdsUsed) | ✅ |
| Cost unchanged after discount (Req-5 AC-5) | ✅ |
| 2x1: revenue=2500, operationCost=2700, operationProfit=-200, `unprofitable` | ✅ |
| 2x1 includes `additionalContext.transactionMetrics` (Req-6 AC-2) | ✅ |
| 2x1 throws for price=0 (Req-6 AC-3) | ✅ |
| Combo: 2 items → itemized.length=2 | ✅ |
| Combo revenue = sum of prices × quantities | ✅ |
| Combo 10% discount applied to total | ✅ |
| Combo rejects mismatched arrays | ✅ |
| Combo rejects non-integer quantity (Req-7 AC-4) | ✅ |
| Target 40% margin for café mediano → required price ≈ 2250 | ✅ |
| Round-trip: calculate price for target → recalculate → matches target margin | ✅ |
| Target 100% margin throws (Req-8 AC-3) | ✅ |

### Section 3 — Rentability Classification (RF-09, Req-9)

| Check | Result |
|---|---|
| ≥40% → `profitable` | ✅ |
| 20–39% → `profitable_reduced_margin` | ✅ |
| <20% → `unprofitable` (including negative) | ✅ |
| Boundary 40% → `profitable` (not reduced) | ✅ |
| Boundary 20% → `profitable_reduced_margin` | ✅ |
| Custom thresholds respected (Req-9 AC-4) | ✅ |
| Defaults loaded when env vars absent (safe=40, caution=20) | ✅ |

### Section 4 — Input Validation (RF-33, Req-1)

| Check | Result |
|---|---|
| Valid product passes | ✅ |
| Missing required fields → field-level errors (Req-1 AC-4) | ✅ |
| Negative price → error on `price` field | ✅ |
| commissionPercent > 100 → error | ✅ |
| Discount: -10% fail, 0/50/100% pass, 150% fail | ✅ |
| TargetMargin: -1% fail, 0/50% pass, 100% fail | ✅ |
| Quantity: 0 fail, 1 pass, 1.5 fail, -1 fail | ✅ |
| ProductId: uppercase fail, spaces fail, empty fail | ✅ |

### Section 5 — Result_Contract Schema (RF-40B)

| Check | Result |
|---|---|
| All 7 top-level fields present | ✅ |
| base and scenario each have price/cost/profit/marginPercent | ✅ |
| delta has profitPerUnit and marginPoints | ✅ |
| formulaVersion is a string | ✅ |
| timestamp is ISO-8601 parseable | ✅ |
| thresholdsUsed matches classification boundaries | ✅ |
| JSON serialization round-trip lossless (Req-40B AC-3) | ✅ |

### Section 6 — Lambda Handler HTTP Contract (Req-13, Req-14, Req-27)

| Handler | Error path | Expected | Result |
|---|---|---|---|
| `calculateMarginHandler` | null body | 400 MISSING_BODY | ✅ |
| `calculateMarginHandler` | invalid JSON | 400 INVALID_JSON | ✅ |
| `calculateMarginHandler` | missing productId | 400 | ✅ |
| `calculateMarginHandler` | discount=150% | 400 | ✅ |
| `calculateMarginHandler` | CORS header | `*` | ✅ |
| `simulatePromotionHandler` | null body | 400 | ✅ |
| `simulatePromotionHandler` | unsupported type | 400 UNSUPPORTED_PROMOTION_TYPE | ✅ |
| `simulatePromotionHandler` | 2x1 missing productId | 400 | ✅ |
| `simulatePromotionHandler` | combo missing productIds | 400 | ✅ |
| `simulatePromotionHandler` | commission_change missing new value | 400 | ✅ |
| `createProductHandler` | null body | 400 | ✅ |
| `createProductHandler` | invalid product | 400 with errors object | ✅ |
| `listProductsHandler` | invalid filter | 400 | ✅ |
| `listProductsHandler` | CORS header | `*` | ✅ |
| `explainResultHandler` | null body | 400 | ✅ |
| `explainResultHandler` | invalid contract | 400 | ✅ |
| `interpretScenarioHandler` | missing query | 400 | ✅ |
| `interpretScenarioHandler` | no Bedrock creds | 503 or 400 | ✅ |

**All 6 handlers load and export a `handler` function correctly.**

### Section 7 — Formatters (RF-03, Req-23)
All currency and percent formatting functions produce correctly typed output with expected patterns. ✅

### Section 8 — Demo Data Consistency (Req-32)

| Check | Result |
|---|---|
| `frontend/src/data/products.json` and `backend/src/config/constants.js` have same products | ✅ |
| productIds match | ✅ |
| Prices match | ✅ |
| All demo products yield margins 30–60% (realistic café margins) | ✅ |
| All demo products pass `validateProduct` | ✅ |
| `ALLOWED_PROMOTION_TYPES` covers all 4 scenario types | ✅ |

### Section 9 — SAM Template (Req-17 AC-6)

| Check | Result |
|---|---|
| 6 Lambda functions defined | ✅ |
| 3 DynamoDB tables defined | ✅ |
| 1 API Gateway defined | ✅ |
| BEDROCK_MODEL_ID env var referenced | ✅ |
| DYNAMODB_TABLE_NAME env var referenced | ✅ |
| RENTABILITY_THRESHOLD vars referenced | ✅ |
| IAM roles defined | ✅ |

### Section 10 — Frontend Structure (Req-18, Req-12)

| Check | Result |
|---|---|
| `<!DOCTYPE html>` present | ✅ |
| `lang` attribute on `<html>` | ✅ |
| Skip link (keyboard nav) | ✅ |
| `aria-live="polite"` and `"assertive"` regions | ✅ |
| `<main>`, `<header>`, `<fieldset>`, `<legend>` | ✅ |
| `<label for>`, `aria-required`, `aria-describedby` | ✅ |
| `<h1>` and multiple `<h2>` headings | ✅ |
| `aria-hidden` on decorative icons | ✅ |
| `<table>` for results display | ✅ |
| All 5 required JS modules exist | ✅ |
| `focus-visible` styles in `accessibility.css` | ✅ |
| CSS custom properties in `variables.css` | ✅ |
| No hardcoded AWS credentials in `api.js` | ✅ |

### Section 11 — Security (Req-30, Req-36)

| Check | Result |
|---|---|
| No AWS access key literals (AKIA…) in backend source | ✅ |
| No hardcoded secret/password literals in backend source | ✅ |
| `.env.example` documents all 7 required env vars | ✅ |
| `.gitignore` excludes `.env` files (backend and frontend) | ✅ |

### Section 12 — Deployment Scripts

All 3 deployment scripts exist: `deploy-backend.sh`, `deploy-frontend.sh`, `load-test-data.sh`. ✅

---

## Issues Found

### Issue 1 (Minor): `listProductsHandler` returns 500 instead of 503/fallback when DynamoDB errors with generic code

**Observed:** When the DynamoDB client throws an error with code other than `DYNAMODB_UNAVAILABLE` or `DYNAMODB_ERROR` (e.g., due to `env.js` configuration throwing before the client is even created), the handler returns `500 INTERNAL_ERROR` instead of using the demo-product fallback.

**Root cause:** `createDynamoDBClient()` calls `getConfig()` internally, which throws a configuration validation error before any DynamoDB call is made. The error code is undefined, so it doesn't match the `FALLBACK_CODES` set.

**Impact:** In a non-configured local environment, `listProducts` returns 500 rather than falling back to demo data. In a properly deployed environment (with env vars set), this path is not triggered.

**Recommendation:** Catch env-config errors in the handler before calling `createDynamoDBClient()`, or widen the fallback trigger to include any non-404 error. The frontend's `app.js` already handles this by falling back to the local `products.json` when the API returns any error — so user impact is low.

**Severity:** Low (no user impact in deployment; local dev falls back via frontend)

---

## Manual Verification Checklist

The following require a live AWS deployment or a browser. Run these after deploying with `scripts/deploy-backend.sh` and `scripts/deploy-frontend.sh`.

### M1. DynamoDB Round-trip (Req-17)
- [ ] `GET /api/products` returns 3 demo products (HTTP 200)
- [ ] `POST /api/products` with valid payload → 201, product retrievable
- [ ] `POST /api/products` with duplicate productId → 409 CONFLICT
- [ ] DynamoDB unavailable (stop table) → `GET /api/products` returns 200 with `fallback: true`

### M2. Live Lambda Smoke Tests (Req-13, Req-14)
- [ ] `POST /api/scenarios/discount` `{ productId: "cafe_mediano", discountPercent: 20 }` → 200, `scenario.price=2000`, `classification="profitable_reduced_margin"`
- [ ] `POST /api/scenarios/2x1` `{ productId: "cafe_mediano" }` → 200, `classification="unprofitable"`
- [ ] `POST /api/scenarios/combo` `{ productIds:["cafe_mediano","medialuna"], quantities:[1,1] }` → 200, `additionalContext.itemized.length=2`
- [ ] `POST /api/scenarios/target-margin` `{ productId: "cafe_mediano", targetMarginPercent: 40 }` → 200, `scenario.price≈2250`
- [ ] Response time (excluding Bedrock) < 500ms on all handlers

### M3. Bedrock Integration (Req-15, Req-16)
- [ ] `POST /api/query/interpret` with Spanish natural language query → 200 with `intent`, `confidence≥0.8`
- [ ] With Bedrock unavailable → 503 with message, all other endpoints functional
- [ ] `POST /api/query/explain` with valid Result_Contract → 200 with explanation text

### M4. Frontend Load & API Communication (Req-19, Req-32)
- [ ] Page loads, 3 demo products visible in product selector
- [ ] Select product → submit natural language query → results table appears
- [ ] Bedrock unavailable → fallback form visible with appropriate message
- [ ] Currency formatted as `2.500,00 ARS` or equivalent locale format
- [ ] Result classification badge shows correct color and icon (✓/⚠/✗)

### M5. Keyboard Navigation (Req-12 AC-1, Req-37 AC-3)
- [ ] Tab from skip-link through all interactive elements in logical order
- [ ] Enter/Space activates buttons and form submit
- [ ] Focus indicator visible on every focused element
- [ ] No keyboard trap anywhere on the page

### M6. Screen Reader & Contrast (Req-12 AC-2, Req-12 AC-4)
- [ ] VoiceOver/NVDA announces results on scenario submit (via `aria-live`)
- [ ] Error messages announced immediately (via `aria-live="assertive"`)
- [ ] All text contrast ≥ 4.5:1 (run axe DevTools, target: 0 critical violations)
- [ ] 200% browser zoom: layout intact, no horizontal scroll on main content

### M7. Multi-browser Test (Req-18 AC-2)
- [ ] Chrome (desktop) — layout and functionality correct
- [ ] Firefox (desktop) — layout and functionality correct
- [ ] Safari (desktop) — layout and functionality correct
- [ ] Mobile Chrome at 320px viewport — vertical stack, touch targets ≥ 44px

### M8. Performance & Cost (Req-14 AC-8, Req-RNF-03)
- [ ] Lambda cold start < 2s (measure in CloudWatch on first invocation)
- [ ] API response time P99 < 500ms (excluding Bedrock handlers)
- [ ] DynamoDB on-demand billing confirmed in AWS console
- [ ] Monthly cost estimate documented

---

## Test Files Location

| File | Description |
|---|---|
| `backend/tests/unit/*.test.js` | 749 unit tests covering all lib modules |
| `backend/tests/integration/*.test.js` | 134 integration tests for handlers and clients |
| `frontend/tests/*.test.js` | 168 frontend unit tests |
| `backend/tests/e2e/e2e.test.js` | **135 new e2e tests** (this task) |

## Running All Tests

```bash
# Backend (all suites including e2e)
cd backend && npm test

# Frontend
cd frontend && npm test

# E2E only
cd backend && npm test -- --testPathPattern="e2e" --forceExit
```

---

*Report generated for task 27.1 of the MarginWise MVP spec.*
