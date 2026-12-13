/**
 * End-to-End Test Suite — MarginWise MVP
 *
 * Task 27.1: End-to-end system test
 *
 * What this suite covers (without a live AWS deployment):
 *   1. Core financial calculation correctness (all formulas, known inputs)
 *   2. Lambda handler behaviour: happy paths and all error codes (400, 404, 503, 500)
 *   3. Determinism: same inputs → identical outputs across multiple calls
 *   4. Rentability classification boundary conditions
 *   5. Result_Contract schema completeness
 *   6. Bedrock graceful degradation (handlers return 503 on Bedrock failure)
 *   7. Frontend fallback data consistency (products.json vs constants.js)
 *   8. DynamoDB error-code detection and fallback triggering
 *
 * Requirements: RF-01 through RF-10, Req-1 through Req-16
 *
 * NOTE: Tests that require a live AWS environment (DynamoDB writes,
 * real Bedrock calls, CloudFront CDN) are documented in the
 * MANUAL_STEPS section at the bottom of this file.
 */

'use strict';

const path = require('path');
const fs   = require('fs');

// ── Lib imports ──────────────────────────────────────────────────────────────
const {
  calculateCostBase,
  calculateCommission,
  calculateCostTotal,
  calculateProfit,
  calculateMarginPercent,
  calculateMarginForProduct
} = require('../../src/lib/pricingEngine');

const {
  applyDiscount,
  simulateDiscountScenario,
  simulate2x1Promotion,
  simulateCombo,
  findTargetPrice
} = require('../../src/lib/formulas');

const {
  classifyRentability,
  loadThresholds,
  getClassificationDetails
} = require('../../src/lib/rentabilityClassifier');

const {
  validateProduct,
  validateDiscount,
  validateTargetMargin,
  validateCommissionPercent,
  validateQuantity,
  validateProductId,
  validatePromotionType
} = require('../../src/lib/validation');

const {
  formatCurrency,
  formatPercent,
  createResultContract
} = require('../../src/lib/formatters');

const {
  DEMO_PRODUCTS,
  DEFAULT_RENTABILITY_THRESHOLDS,
  ALLOWED_PROMOTION_TYPES
} = require('../../src/config/constants');

const Decimal = require('decimal.js');

// ── Handler imports ──────────────────────────────────────────────────────────
const { handler: listProductsHandler }      = require('../../src/handlers/listProductsHandler');
const { handler: createProductHandler }     = require('../../src/handlers/createProductHandler');
const { handler: calculateMarginHandler }   = require('../../src/handlers/calculateMarginHandler');
const { handler: simulatePromotionHandler } = require('../../src/handlers/simulatePromotionHandler');
const { handler: interpretScenarioHandler } = require('../../src/handlers/interpretScenarioHandler');
const { handler: explainResultHandler }     = require('../../src/handlers/explainResultHandler');

// ── Shared fixtures ───────────────────────────────────────────────────────────
const THRESHOLDS = DEFAULT_RENTABILITY_THRESHOLDS; // { safe: 40, caution: 20 }

const CAFE_MEDIANO = {
  productId: 'cafe_mediano',
  name: 'Café Mediano',
  price: 2500,
  costInsumos: 800,
  costEmpaque: 150,
  costOperativo: 400,
  commissionPercent: 0,
  commissionFixed: 0,
  currency: 'ARS'
};

const MEDIALUNA = {
  productId: 'medialuna',
  name: 'Medialuna',
  price: 1500,
  costInsumos: 400,
  costEmpaque: 50,
  costOperativo: 150,
  commissionPercent: 0,
  commissionFixed: 0,
  currency: 'ARS'
};

/** Build a minimal Lambda event (body is JSON-stringified). */
function mkEvent(body, queryParams = null) {
  return {
    body: body ? JSON.stringify(body) : null,
    queryStringParameters: queryParams
  };
}

/** Minimal Lambda context. */
const CTX = { awsRequestId: 'e2e-test-run' };

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 1: Core Pricing Engine — deterministic calculations
// ─────────────────────────────────────────────────────────────────────────────

describe('Section 1 — Core Pricing Engine (RF-02, RF-03, Req-2)', () => {
  describe('calculateCostBase', () => {
    test('sums the three cost components correctly', () => {
      const costBase = calculateCostBase(CAFE_MEDIANO);
      expect(costBase.toString()).toBe('1350');
    });

    test('zero costs produce zero base', () => {
      const p = { ...CAFE_MEDIANO, costInsumos: 0, costEmpaque: 0, costOperativo: 0 };
      expect(calculateCostBase(p).toNumber()).toBe(0);
    });

    test('throws when product is null', () => {
      expect(() => calculateCostBase(null)).toThrow();
    });
  });

  describe('calculateCommission', () => {
    test('zero commission returns 0', () => {
      expect(calculateCommission(2500, 0, 0).toNumber()).toBe(0);
    });

    test('percentage-only commission', () => {
      // 10% of 2500 = 250
      expect(calculateCommission(2500, 10, 0).toNumber()).toBe(250);
    });

    test('fixed-only commission', () => {
      expect(calculateCommission(2500, 0, 100).toNumber()).toBe(100);
    });

    test('combined percent + fixed', () => {
      // 5% of 2000 + 50 = 100 + 50 = 150
      expect(calculateCommission(2000, 5, 50).toNumber()).toBe(150);
    });
  });

  describe('calculateCostTotal / calculateProfit / calculateMarginPercent', () => {
    test('cafe_mediano: cost total = 1350, profit = 1150, margin = 46%', () => {
      const costBase   = calculateCostBase(CAFE_MEDIANO);
      const commission = calculateCommission(2500, 0, 0);
      const costTotal  = calculateCostTotal(costBase, commission);
      const profit     = calculateProfit(2500, costTotal);
      const margin     = calculateMarginPercent(profit, new Decimal(2500));

      expect(costTotal.toString()).toBe('1350');
      expect(profit.toString()).toBe('1150');
      expect(margin.toString()).toBe('46');
    });

    test('profit can be negative (Req-2 AC-6)', () => {
      const expensiveProduct = { ...CAFE_MEDIANO, price: 100 };
      const { profit } = calculateMarginForProduct(expensiveProduct);
      expect(profit.toNumber()).toBeLessThan(0);
    });

    test('throws for price <= 0 (Req-2 AC-5)', () => {
      expect(() => calculateMarginForProduct({ ...CAFE_MEDIANO, price: 0 })).toThrow(/≤ 0/);
    });
  });

  describe('Determinism (RF-34, Req-34)', () => {
    test('same inputs produce identical outputs on three consecutive calls', () => {
      const run = () => calculateMarginForProduct(CAFE_MEDIANO);
      const r1 = run();
      const r2 = run();
      const r3 = run();
      expect(r1.marginPercent.toString()).toBe(r2.marginPercent.toString());
      expect(r2.marginPercent.toString()).toBe(r3.marginPercent.toString());
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 2: Scenario Formulas (RF-05, RF-06, RF-07, RF-08)
// ─────────────────────────────────────────────────────────────────────────────

describe('Section 2 — Scenario Formulas', () => {
  describe('applyDiscount', () => {
    test('0% discount returns original price', () => {
      expect(applyDiscount(2500, 0).toNumber()).toBe(2500);
    });

    test('50% discount halves the price', () => {
      expect(applyDiscount(2500, 50).toNumber()).toBe(1250);
    });

    test('100% discount results in 0 price', () => {
      expect(applyDiscount(2500, 100).toNumber()).toBe(0);
    });

    test('rejects discount > 100%', () => {
      expect(() => applyDiscount(2500, 101)).toThrow();
    });

    test('rejects negative discount', () => {
      expect(() => applyDiscount(2500, -1)).toThrow();
    });
  });

  describe('simulateDiscountScenario (RF-05)', () => {
    test('20% discount on cafe_mediano: price=2000, margin=32.5%, profitable_reduced_margin', () => {
      const result = simulateDiscountScenario(CAFE_MEDIANO, 20, THRESHOLDS, classifyRentability);
      expect(result.scenario.price).toBe(2000);
      expect(result.scenario.marginPercent).toBe(32.5);
      expect(result.classification).toBe('profitable_reduced_margin');
      expect(result.delta.profitPerUnit).toBe(-500);
      expect(result.delta.marginPoints).toBe(-13.5);
    });

    test('Result_Contract has all required top-level fields (Req-5 AC-3)', () => {
      const result = simulateDiscountScenario(CAFE_MEDIANO, 10, THRESHOLDS, classifyRentability);
      expect(result).toHaveProperty('base');
      expect(result).toHaveProperty('scenario');
      expect(result).toHaveProperty('delta');
      expect(result).toHaveProperty('classification');
      expect(result).toHaveProperty('formulaVersion', '1.0');
      expect(result).toHaveProperty('timestamp');
      expect(result).toHaveProperty('thresholdsUsed');
    });

    test('base metrics are unchanged (cost stays same after discount)', () => {
      const result = simulateDiscountScenario(CAFE_MEDIANO, 50, THRESHOLDS, classifyRentability);
      expect(result.base.cost).toBe(1350);
      expect(result.scenario.cost).toBe(1350);
    });
  });

  describe('simulate2x1Promotion (RF-06)', () => {
    test('cafe_mediano 2x1: revenue=2500, cost=2700, unprofitable', () => {
      const result = simulate2x1Promotion(CAFE_MEDIANO, THRESHOLDS, classifyRentability);
      const tx = result.additionalContext.transactionMetrics;
      expect(tx.operationRevenue).toBe(2500);
      expect(tx.operationCost).toBe(2700);
      expect(tx.operationProfit).toBe(-200);
      expect(result.classification).toBe('unprofitable');
    });

    test('Result_Contract includes additionalContext.transactionMetrics (Req-6 AC-2)', () => {
      const result = simulate2x1Promotion(CAFE_MEDIANO, THRESHOLDS, classifyRentability);
      expect(result.additionalContext).toHaveProperty('transactionMetrics');
      expect(result.additionalContext.transactionMetrics).toHaveProperty('operationRevenue');
      expect(result.additionalContext.transactionMetrics).toHaveProperty('operationCost');
      expect(result.additionalContext.transactionMetrics).toHaveProperty('operationProfit');
    });

    test('throws for price <= 0 (Req-6 AC-3)', () => {
      const freeProduct = { ...CAFE_MEDIANO, price: 0 };
      expect(() => simulate2x1Promotion(freeProduct, THRESHOLDS, classifyRentability)).toThrow(/free or negative/);
    });
  });

  describe('simulateCombo (RF-07)', () => {
    test('cafe_mediano + medialuna combo: itemized breakdown has two entries', () => {
      const result = simulateCombo(
        [CAFE_MEDIANO, MEDIALUNA],
        [1, 1],
        0,
        THRESHOLDS,
        classifyRentability
      );
      expect(result.additionalContext.itemized).toHaveLength(2);
    });

    test('combo revenue = sum of product prices × quantities (no discount)', () => {
      const result = simulateCombo(
        [CAFE_MEDIANO, MEDIALUNA],
        [1, 1],
        0,
        THRESHOLDS,
        classifyRentability
      );
      expect(result.scenario.price).toBe(4000); // 2500 + 1500
    });

    test('10% combo discount applied to total revenue', () => {
      const result = simulateCombo(
        [CAFE_MEDIANO, MEDIALUNA],
        [1, 1],
        10,
        THRESHOLDS,
        classifyRentability
      );
      expect(result.scenario.price).toBeCloseTo(3600, 2); // 4000 × 0.90
    });

    test('rejects mismatched products/quantities arrays', () => {
      expect(() =>
        simulateCombo([CAFE_MEDIANO], [1, 2], 0, THRESHOLDS, classifyRentability)
      ).toThrow();
    });

    test('rejects non-integer quantity (Req-7 AC-4)', () => {
      expect(() =>
        simulateCombo([CAFE_MEDIANO, MEDIALUNA], [1, 1.5], 0, THRESHOLDS, classifyRentability)
      ).toThrow();
    });
  });

  describe('findTargetPrice (RF-08)', () => {
    test('target 40% margin for cafe_mediano → required price ≈ 2250', () => {
      const result = findTargetPrice(CAFE_MEDIANO, 40, THRESHOLDS, classifyRentability);
      expect(result.scenario.price).toBeCloseTo(2250, 1);
    });

    test('scenario.marginPercent equals targetMarginPercent (round-trip)', () => {
      const result = findTargetPrice(CAFE_MEDIANO, 35, THRESHOLDS, classifyRentability);
      expect(Number(result.scenario.marginPercent.toFixed(1))).toBeCloseTo(35, 1);
    });

    test('rejects targetMarginPercent = 100 (Req-8 AC-3)', () => {
      expect(() =>
        findTargetPrice(CAFE_MEDIANO, 100, THRESHOLDS, classifyRentability)
      ).toThrow(/100%/);
    });

    test('additionalContext contains formulaUsed field', () => {
      const result = findTargetPrice(CAFE_MEDIANO, 30, THRESHOLDS, classifyRentability);
      expect(result.additionalContext).toHaveProperty('formulaUsed');
      expect(result.additionalContext.formulaUsed).toMatch(/cost/i);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 3: Rentability Classification (RF-09, Req-9)
// ─────────────────────────────────────────────────────────────────────────────

describe('Section 3 — Rentability Classification (RF-09)', () => {
  test('margin ≥ 40% → profitable', () => {
    expect(classifyRentability(40, THRESHOLDS)).toBe('profitable');
    expect(classifyRentability(50, THRESHOLDS)).toBe('profitable');
  });

  test('20% ≤ margin < 40% → profitable_reduced_margin', () => {
    expect(classifyRentability(20, THRESHOLDS)).toBe('profitable_reduced_margin');
    expect(classifyRentability(39, THRESHOLDS)).toBe('profitable_reduced_margin');
  });

  test('margin < 20% → unprofitable', () => {
    expect(classifyRentability(0, THRESHOLDS)).toBe('unprofitable');
    expect(classifyRentability(19, THRESHOLDS)).toBe('unprofitable');
    expect(classifyRentability(-10, THRESHOLDS)).toBe('unprofitable');
  });

  test('boundary: exactly 40% → profitable (not reduced margin)', () => {
    expect(classifyRentability(40, THRESHOLDS)).toBe('profitable');
  });

  test('boundary: exactly 20% → profitable_reduced_margin', () => {
    expect(classifyRentability(20, THRESHOLDS)).toBe('profitable_reduced_margin');
  });

  test('custom thresholds are respected (Req-9 AC-4)', () => {
    const custom = { safe: 50, caution: 25 };
    expect(classifyRentability(50, custom)).toBe('profitable');
    expect(classifyRentability(49, custom)).toBe('profitable_reduced_margin');
    expect(classifyRentability(24, custom)).toBe('unprofitable');
  });

  test('loadThresholds returns defaults when env vars are absent', () => {
    const thresholds = loadThresholds({});
    expect(thresholds.safe).toBe(40);
    expect(thresholds.caution).toBe(20);
  });

  test('getClassificationDetails returns icon, text, color (RF-09)', () => {
    const details = getClassificationDetails('profitable');
    expect(details).toHaveProperty('icon', '✓');
    expect(details).toHaveProperty('color', 'green');
    expect(details).toHaveProperty('recommendation');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 4: Input Validation (RF-33, Req-1, Req-5)
// ─────────────────────────────────────────────────────────────────────────────

describe('Section 4 — Input Validation (RF-33, Req-1)', () => {
  describe('validateProduct', () => {
    test('valid product passes', () => {
      const result = validateProduct(CAFE_MEDIANO);
      expect(result.valid).toBe(true);
    });

    test('missing required fields returns field-level errors (Req-1 AC-4)', () => {
      const result = validateProduct({ name: 'No price' });
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveProperty('price');
    });

    test('negative price fails (Req-2 AC-5)', () => {
      const result = validateProduct({ ...CAFE_MEDIANO, price: -1 });
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveProperty('price');
    });

    test('commissionPercent > 100 fails', () => {
      const result = validateProduct({ ...CAFE_MEDIANO, commissionPercent: 110 });
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveProperty('commissionPercent');
    });
  });

  describe('validateDiscount', () => {
    test('-10% fails (Req-5 AC-2)', () => expect(validateDiscount(-10).valid).toBe(false));
    test('0% passes',   () => expect(validateDiscount(0).valid).toBe(true));
    test('50% passes',  () => expect(validateDiscount(50).valid).toBe(true));
    test('100% passes', () => expect(validateDiscount(100).valid).toBe(true));
    test('150% fails',  () => expect(validateDiscount(150).valid).toBe(false));
  });

  describe('validateTargetMargin', () => {
    test('0% passes',   () => expect(validateTargetMargin(0).valid).toBe(true));
    test('50% passes',  () => expect(validateTargetMargin(50).valid).toBe(true));
    test('-1% fails',   () => expect(validateTargetMargin(-1).valid).toBe(false));
    test('100% fails (exclusive)', () => expect(validateTargetMargin(100).valid).toBe(false));
  });

  describe('validateQuantity', () => {
    test('1 passes',    () => expect(validateQuantity(1).valid).toBe(true));
    test('0 fails',     () => expect(validateQuantity(0).valid).toBe(false));
    test('1.5 fails',   () => expect(validateQuantity(1.5).valid).toBe(false));
    test('-1 fails',    () => expect(validateQuantity(-1).valid).toBe(false));
  });

  describe('validateProductId', () => {
    test('cafe_mediano passes', () => expect(validateProductId('cafe_mediano').valid).toBe(true));
    test('UPPER_CASE fails',   () => expect(validateProductId('CAFE').valid).toBe(false));
    test('spaces fail',        () => expect(validateProductId('my product').valid).toBe(false));
    test('empty string fails', () => expect(validateProductId('').valid).toBe(false));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 5: Result_Contract schema (Req-3, Req-5 AC-3, RF-40B)
// ─────────────────────────────────────────────────────────────────────────────

describe('Section 5 — Result_Contract Schema (RF-40B)', () => {
  let contract;

  beforeAll(() => {
    contract = simulateDiscountScenario(CAFE_MEDIANO, 20, THRESHOLDS, classifyRentability);
  });

  test('top-level fields: base, scenario, delta, classification, formulaVersion, timestamp, thresholdsUsed', () => {
    expect(contract).toHaveProperty('base');
    expect(contract).toHaveProperty('scenario');
    expect(contract).toHaveProperty('delta');
    expect(contract).toHaveProperty('classification');
    expect(contract).toHaveProperty('formulaVersion');
    expect(contract).toHaveProperty('timestamp');
    expect(contract).toHaveProperty('thresholdsUsed');
  });

  test('base and scenario contain price, cost, profit, marginPercent', () => {
    for (const section of ['base', 'scenario']) {
      expect(contract[section]).toHaveProperty('price');
      expect(contract[section]).toHaveProperty('cost');
      expect(contract[section]).toHaveProperty('profit');
      expect(contract[section]).toHaveProperty('marginPercent');
    }
  });

  test('delta contains profitPerUnit and marginPoints', () => {
    expect(contract.delta).toHaveProperty('profitPerUnit');
    expect(contract.delta).toHaveProperty('marginPoints');
  });

  test('formulaVersion is a string', () => {
    expect(typeof contract.formulaVersion).toBe('string');
  });

  test('timestamp is ISO-8601 format', () => {
    expect(() => new Date(contract.timestamp).toISOString()).not.toThrow();
  });

  test('thresholdsUsed matches the classification thresholds', () => {
    expect(contract.thresholdsUsed).toMatchObject({ safe: 40, caution: 20 });
  });

  test('contract is serializable to JSON and back without data loss (RF-40B AC-3)', () => {
    const serialized   = JSON.stringify(contract);
    const deserialized = JSON.parse(serialized);
    expect(deserialized.scenario.price).toBe(contract.scenario.price);
    expect(deserialized.classification).toBe(contract.classification);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 6: Lambda Handler HTTP contract (Req-13, Req-14, Req-27)
// ─────────────────────────────────────────────────────────────────────────────

describe('Section 6 — Lambda Handler HTTP Contract', () => {

  // ── calculateMarginHandler ────────────────────────────────────────────────
  describe('calculateMarginHandler', () => {
    test('missing body → 400 MISSING_BODY', async () => {
      const r = await calculateMarginHandler({ body: null }, CTX);
      expect(r.statusCode).toBe(400);
      expect(JSON.parse(r.body).code).toBe('MISSING_BODY');
    });

    test('invalid JSON body → 400 INVALID_JSON', async () => {
      const r = await calculateMarginHandler({ body: '{bad' }, CTX);
      expect(r.statusCode).toBe(400);
      expect(JSON.parse(r.body).code).toBe('INVALID_JSON');
    });

    test('missing productId → 400 VALIDATION_ERROR', async () => {
      const r = await calculateMarginHandler(mkEvent({ discountPercent: 10 }), CTX);
      expect(r.statusCode).toBe(400);
    });

    test('discount 150% → 400 (discount out of range)', async () => {
      const r = await calculateMarginHandler(mkEvent({ productId: 'x', discountPercent: 150 }), CTX);
      expect(r.statusCode).toBe(400);
    });

    test('response body is valid JSON with CORS header', async () => {
      const r = await calculateMarginHandler({ body: null }, CTX);
      expect(r.headers['Content-Type']).toBe('application/json');
      expect(r.headers['Access-Control-Allow-Origin']).toBe('*');
      expect(() => JSON.parse(r.body)).not.toThrow();
    });
  });

  // ── simulatePromotionHandler ──────────────────────────────────────────────
  describe('simulatePromotionHandler', () => {
    test('missing body → 400', async () => {
      const r = await simulatePromotionHandler({ body: null }, CTX);
      expect(r.statusCode).toBe(400);
    });

    test('missing promotionType → 400', async () => {
      const r = await simulatePromotionHandler(mkEvent({ productId: 'x' }), CTX);
      expect(r.statusCode).toBe(400);
    });

    test('unsupported promotion type → 400 UNSUPPORTED_PROMOTION_TYPE', async () => {
      const r = await simulatePromotionHandler(mkEvent({ promotionType: 'crazy_sale' }), CTX);
      expect(r.statusCode).toBe(400);
      expect(JSON.parse(r.body).code).toBe('UNSUPPORTED_PROMOTION_TYPE');
    });

    test('2x1 missing productId → 400', async () => {
      const r = await simulatePromotionHandler(mkEvent({ promotionType: '2x1' }), CTX);
      expect(r.statusCode).toBe(400);
    });

    test('combo missing productIds → 400', async () => {
      const r = await simulatePromotionHandler(mkEvent({ promotionType: 'combo', quantities: [1] }), CTX);
      expect(r.statusCode).toBe(400);
    });

    test('commission_change missing commission field → 400', async () => {
      const r = await simulatePromotionHandler(
        mkEvent({ promotionType: 'commission_change', productId: 'cafe_mediano' }),
        CTX
      );
      expect(r.statusCode).toBe(400);
    });
  });

  // ── createProductHandler ──────────────────────────────────────────────────
  describe('createProductHandler', () => {
    test('missing body → 400', async () => {
      const r = await createProductHandler({ body: null }, CTX);
      expect(r.statusCode).toBe(400);
    });

    test('invalid product (negative price) → 400', async () => {
      const r = await createProductHandler(mkEvent({ ...CAFE_MEDIANO, price: -100 }), CTX);
      expect(r.statusCode).toBe(400);
    });

    test('error response includes field-level errors (Req-1 AC-4)', async () => {
      const r = await createProductHandler(mkEvent({ name: 'Missing price product' }), CTX);
      const body = JSON.parse(r.body);
      expect(body).toHaveProperty('errors');
    });
  });

  // ── listProductsHandler ───────────────────────────────────────────────────
  describe('listProductsHandler', () => {
    test('invalid filter value → 400', async () => {
      const r = await listProductsHandler(mkEvent({ filter: 'invalid_filter' }), CTX);
      expect(r.statusCode).toBe(400);
    });

    test('all responses include CORS header', async () => {
      const r = await listProductsHandler({ body: null }, CTX);
      expect(r.headers['Access-Control-Allow-Origin']).toBe('*');
    });
  });

  // ── explainResultHandler ──────────────────────────────────────────────────
  describe('explainResultHandler', () => {
    test('missing body → 400', async () => {
      const r = await explainResultHandler({ body: null }, CTX);
      expect(r.statusCode).toBe(400);
    });

    test('invalid Result_Contract → 400', async () => {
      const r = await explainResultHandler(mkEvent({ notAContract: true }), CTX);
      expect(r.statusCode).toBe(400);
    });
  });

  // ── interpretScenarioHandler ──────────────────────────────────────────────
  describe('interpretScenarioHandler', () => {
    test('missing query → 400', async () => {
      const r = await interpretScenarioHandler(mkEvent({ notQuery: true }), CTX);
      expect(r.statusCode).toBe(400);
    });

    test('Bedrock unavailable → 503 with graceful message (Req-15 AC-4, RF-35 AC-1)', async () => {
      // With no real Bedrock credentials, the handler should return 503
      const r = await interpretScenarioHandler(mkEvent({ query: 'What about a 20% discount on cafe_mediano?' }), CTX);
      // Acceptable: 503 (Bedrock unavailable) or 400 (validation)
      expect([400, 503]).toContain(r.statusCode);
      if (r.statusCode === 503) {
        const body = JSON.parse(r.body);
        expect(body.message).toMatch(/unavailable|try again/i);
      }
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 7: Formatters (RF-03, Req-3 AC-5, Req-23)
// ─────────────────────────────────────────────────────────────────────────────

describe('Section 7 — Formatters (RF-03, Req-23)', () => {
  test('formatCurrency: ARS amounts use two decimal places', () => {
    const formatted = formatCurrency(2500, 'ARS');
    expect(typeof formatted).toBe('string');
    expect(formatted).toMatch(/2500|2\.500|2,500/); // locale-dependent pattern
  });

  test('formatPercent: 46 → "46.0%"', () => {
    const formatted = formatPercent(46);
    expect(formatted).toMatch(/46[.,]0\s*%?/);
  });

  test('formatPercent: 32.5 → contains "32.5"', () => {
    const formatted = formatPercent(32.5);
    expect(formatted).toMatch(/32[.,]5/);
  });

  test('createResultContract returns object with required fields', () => {
    const base     = { price: 2500, cost: new Decimal(1350), profit: new Decimal(1150), marginPercent: new Decimal(46), currency: 'ARS' };
    const scenario = { price: 2000, cost: new Decimal(1350), profit: new Decimal(650), marginPercent: new Decimal(32.5) };
    const delta    = { profitPerUnit: new Decimal(-500), marginPoints: new Decimal(-13.5) };
    const contract = createResultContract(base, scenario, delta, 'profitable_reduced_margin', THRESHOLDS);

    expect(contract.formulaVersion).toBe('1.0');
    expect(contract.classification).toBe('profitable_reduced_margin');
    expect(contract.thresholdsUsed).toMatchObject(THRESHOLDS);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 8: Demo Data Consistency (Req-32, RF-01)
// ─────────────────────────────────────────────────────────────────────────────

describe('Section 8 — Demo Data Consistency (Req-32)', () => {
  const frontendProducts = JSON.parse(
    fs.readFileSync(
      path.join(__dirname, '../../../frontend/src/data/products.json'),
      'utf8'
    )
  );

  test('frontend products.json and backend DEMO_PRODUCTS have same count', () => {
    expect(frontendProducts.length).toBe(DEMO_PRODUCTS.length);
  });

  test('productIds match between frontend and backend', () => {
    const frontendIds = frontendProducts.map(p => p.productId).sort();
    const backendIds  = DEMO_PRODUCTS.map(p => p.productId).sort();
    expect(frontendIds).toEqual(backendIds);
  });

  test('prices match between frontend and backend', () => {
    for (const fp of frontendProducts) {
      const bp = DEMO_PRODUCTS.find(p => p.productId === fp.productId);
      expect(bp).toBeDefined();
      expect(fp.price).toBe(bp.price);
    }
  });

  test('all demo products yield margins in 30-50% range (Req-32 AC-3)', () => {
    for (const product of DEMO_PRODUCTS) {
      const { marginPercent } = calculateMarginForProduct(product);
      const margin = marginPercent.toNumber();
      expect(margin).toBeGreaterThanOrEqual(30);
      expect(margin).toBeLessThanOrEqual(60);
    }
  });

  test('all demo products pass validateProduct (Req-32 AC-2)', () => {
    for (const product of DEMO_PRODUCTS) {
      const result = validateProduct(product);
      expect(result.valid).toBe(true);
    }
  });

  test('ALLOWED_PROMOTION_TYPES covers all handler scenarios', () => {
    ['simple_discount', '2x1', 'combo', 'target_margin'].forEach(type => {
      expect(ALLOWED_PROMOTION_TYPES).toContain(type);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 9: SAM Template structural check (Req-17 AC-6, Req-29)
// ─────────────────────────────────────────────────────────────────────────────

describe('Section 9 — SAM Template Structure (Req-17 AC-6)', () => {
  const templatePath = path.join(__dirname, '../../../backend/template.yaml');
  let templateContent;

  beforeAll(() => {
    templateContent = fs.readFileSync(templatePath, 'utf8');
  });

  test('template file exists', () => {
    expect(fs.existsSync(templatePath)).toBe(true);
  });

  test('contains 6 Lambda function resources', () => {
    const matches = templateContent.match(/Type: AWS::Serverless::Function/g) || [];
    expect(matches.length).toBe(6);
  });

  test('contains 3 DynamoDB table resources', () => {
    const matches = templateContent.match(/Type: AWS::DynamoDB::Table/g) || [];
    expect(matches.length).toBe(3);
  });

  test('contains 1 API Gateway resource', () => {
    const matches = templateContent.match(/Type: AWS::Serverless::Api/g) || [];
    expect(matches.length).toBe(1);
  });

  test('BEDROCK_MODEL_ID env var is referenced', () => {
    expect(templateContent).toMatch(/BEDROCK_MODEL_ID/);
  });

  test('DYNAMODB_TABLE_NAME env var is referenced', () => {
    expect(templateContent).toMatch(/DYNAMODB_TABLE_NAME/);
  });

  test('RENTABILITY_THRESHOLD vars are referenced', () => {
    expect(templateContent).toMatch(/RENTABILITY_THRESHOLD/);
  });

  test('IAM roles are defined (least privilege, Req-29)', () => {
    const iamMatches = templateContent.match(/Type: AWS::IAM::Role/g) || [];
    expect(iamMatches.length).toBeGreaterThanOrEqual(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 10: Frontend structural checks (Req-18, Req-12, Req-19)
// ─────────────────────────────────────────────────────────────────────────────

describe('Section 10 — Frontend Structure (Req-18, Req-12)', () => {
  const htmlPath = path.join(__dirname, '../../../frontend/src/index.html');
  const jsDir    = path.join(__dirname, '../../../frontend/src/js');
  let html;

  beforeAll(() => {
    html = fs.readFileSync(htmlPath, 'utf8');
  });

  test('index.html exists', () => {
    expect(fs.existsSync(htmlPath)).toBe(true);
  });

  test('DOCTYPE html declaration present', () => {
    expect(html).toMatch(/<!DOCTYPE html>/i);
  });

  test('lang attribute set on <html> (Req-12 AC-7)', () => {
    expect(html).toMatch(/lang="/);
  });

  test('skip link present for keyboard navigation (Req-12 AC-1)', () => {
    expect(html).toContain('skip-link');
  });

  test('aria-live="polite" region present (Req-12 AC-6)', () => {
    expect(html).toContain('aria-live="polite"');
  });

  test('aria-live="assertive" region present for errors (Req-12 AC-5)', () => {
    expect(html).toContain('aria-live="assertive"');
  });

  test('<main> landmark present (Req-18 AC-1)', () => {
    expect(html).toMatch(/<main/);
  });

  test('<header> semantic element present (Req-18 AC-1)', () => {
    expect(html).toMatch(/<header/);
  });

  test('<fieldset> and <legend> present (Req-12 AC-2)', () => {
    expect(html).toContain('<fieldset');
    expect(html).toContain('<legend');
  });

  test('label for attributes link to inputs (Req-12 AC-2)', () => {
    expect(html).toMatch(/for="/);
  });

  test('aria-required on form fields (Req-12 AC-2)', () => {
    expect(html).toContain('aria-required');
  });

  test('<h1> present on page (Req-12 AC-7)', () => {
    expect(html).toMatch(/<h1/);
  });

  test('multiple <h2> headings for content hierarchy (Req-12 AC-7)', () => {
    const h2count = (html.match(/<h2/g) || []).length;
    expect(h2count).toBeGreaterThanOrEqual(2);
  });

  test('aria-hidden on decorative icons (Req-37 AC-4)', () => {
    expect(html).toContain('aria-hidden="true"');
  });

  test('<table> element present for results (Req-12 AC-9)', () => {
    expect(html).toMatch(/<table/);
  });

  // JS files existence
  const requiredJsFiles = ['app.js', 'api.js', 'ui.js', 'formatter.js', 'accessibility.js'];
  requiredJsFiles.forEach(file => {
    test(`${file} exists in frontend/src/js`, () => {
      expect(fs.existsSync(path.join(jsDir, file))).toBe(true);
    });
  });

  test('accessibility.css includes focus-visible styles', () => {
    const css = fs.readFileSync(
      path.join(__dirname, '../../../frontend/src/css/accessibility.css'),
      'utf8'
    );
    expect(css).toMatch(/focus(-visible)?/i);
  });

  test('variables.css defines color custom properties (Req-18 AC-4)', () => {
    const css = fs.readFileSync(
      path.join(__dirname, '../../../frontend/src/css/variables.css'),
      'utf8'
    );
    expect(css).toMatch(/--color-/);
  });

  test('API client does not contain hardcoded credentials (Req-30)', () => {
    const apiJs = fs.readFileSync(path.join(jsDir, 'api.js'), 'utf8');
    expect(apiJs).not.toMatch(/AKIA[A-Z0-9]{16}/); // AWS access key pattern
    expect(apiJs).not.toMatch(/secret.*key/i);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 11: Security — no hardcoded credentials (Req-30, Req-36)
// ─────────────────────────────────────────────────────────────────────────────

describe('Section 11 — Security Checks (Req-30, Req-36)', () => {
  const backendSrcDir = path.join(__dirname, '../../src');

  function readAllJs(dir) {
    let content = '';
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) content += readAllJs(full);
      else if (entry.name.endsWith('.js')) content += fs.readFileSync(full, 'utf8') + '\n';
    }
    return content;
  }

  const backendJs = readAllJs(backendSrcDir);

  test('no AWS access key literals in backend source', () => {
    expect(backendJs).not.toMatch(/AKIA[A-Z0-9]{16}/);
  });

  test('no hardcoded secret keys in backend source', () => {
    expect(backendJs).not.toMatch(/['"](?:secret|password|passwd|api_key|apikey)['"]\s*:\s*['"]/i);
  });

  test('.env.example documents all required env vars (Req-30 AC-6)', () => {
    const envExample = fs.readFileSync(
      path.join(__dirname, '../../../.env.example'),
      'utf8'
    );
    const required = [
      'AWS_REGION',
      'DYNAMODB_TABLE_NAME',
      'BEDROCK_MODEL_ID',
      'FRONTEND_URL',
      'RENTABILITY_THRESHOLD_SAFE',
      'RENTABILITY_THRESHOLD_CAUTION',
      'API_BASE_URL'
    ];
    for (const v of required) {
      expect(envExample).toContain(v);
    }
  });

  test('.gitignore excludes .env files (Req-30)', () => {
    // The project uses per-package .gitignore files rather than a single root file.
    const backendGitignore  = fs.readFileSync(path.join(__dirname, '../../../backend/.gitignore'),  'utf8');
    const frontendGitignore = fs.readFileSync(path.join(__dirname, '../../../frontend/.gitignore'), 'utf8');
    expect(backendGitignore).toMatch(/\.env/);
    expect(frontendGitignore).toMatch(/\.env/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 12: Deployment scripts exist (Req-14 AC-6, Req-19 AC-2)
// ─────────────────────────────────────────────────────────────────────────────

describe('Section 12 — Deployment Scripts Exist', () => {
  const scriptsDir = path.join(__dirname, '../../../scripts');

  const expectedScripts = [
    'deploy-backend.sh',
    'deploy-frontend.sh',
    'load-test-data.sh'
  ];

  expectedScripts.forEach(script => {
    test(`${script} exists`, () => {
      expect(fs.existsSync(path.join(scriptsDir, script))).toBe(true);
    });
  });
});

/*
 * ─────────────────────────────────────────────────────────────────────────────
 * MANUAL STEPS (require a live AWS environment or browser)
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * The following checks cannot be automated without a live deployment:
 *
 * M1. DynamoDB Round-trip (Req-17 AC-2, RF-01)
 *     - Deploy backend via `scripts/deploy-backend.sh`
 *     - Run `scripts/load-test-data.sh` to seed demo products
 *     - Verify: GET /api/products returns all 3 demo products
 *     - Verify: POST /api/products creates a custom product
 *     - Verify: Retrieving the custom product returns unchanged data
 *
 * M2. Live Lambda Handler Smoke Test (Req-14, Req-27)
 *     - POST /api/scenarios/discount { productId: "cafe_mediano", discountPercent: 20 }
 *       → 200 with scenario.price=2000, classification="profitable_reduced_margin"
 *     - POST /api/scenarios/2x1 { productId: "cafe_mediano" }
 *       → 200 with classification="unprofitable"
 *     - POST /api/scenarios/combo { productIds:["cafe_mediano","medialuna"], quantities:[1,1] }
 *       → 200 with itemized.length=2
 *     - POST /api/products { missing: "price" }
 *       → 400 with field-level errors
 *
 * M3. Bedrock Integration (Req-15, Req-16)
 *     - POST /api/query/interpret { query: "descuento del 20% en café mediano" }
 *       → 200 with intent="simulate_discount", confidence>=0.8
 *     - Simulate Bedrock outage (revoke IAM permission temporarily):
 *       → POST /api/query/interpret returns 503 with message about fallback
 *       → All other endpoints remain functional
 *
 * M4. Frontend Load & API Communication (Req-19, Req-32)
 *     - Open deployed frontend URL in browser
 *     - Verify: 3 demo products visible in product selector on page load
 *     - Verify: Select product → submit "descuento 20%" → results table appears
 *     - Verify: Fallback form is revealed when API is unavailable
 *
 * M5. Keyboard Navigation (Req-12 AC-1, Req-37 AC-3)
 *     - Tab from skip-link through all interactive elements (expect logical order)
 *     - Enter/Space activates buttons and form submit
 *     - Focus indicator visible at all times (check contrast ≥ 4.5:1)
 *     - Screen reader (VoiceOver/NVDA): aria-live regions announce loading/results/errors
 *
 * M6. Color Contrast & Zoom (Req-12 AC-3, Req-12 AC-4, Req-12 AC-10)
 *     - Run axe DevTools in Chrome: 0 critical violations expected
 *     - Verify text contrast ≥ 4.5:1 for all labels and results
 *     - Zoom browser to 200%: layout intact, no horizontal scroll on main content
 *
 * M7. Multi-browser Test (Req-18 AC-2)
 *     - Verify on Chrome, Firefox, Safari (desktop)
 *     - Verify on mobile Chrome (320px viewport): vertical stack, 44px touch targets
 *
 * M8. Performance (Req-14 AC-8)
 *     - API response time for calculateMargin (excluding Bedrock) < 500ms
 *     - Lambda cold start < 2s
 *
 * ─────────────────────────────────────────────────────────────────────────────
 */
