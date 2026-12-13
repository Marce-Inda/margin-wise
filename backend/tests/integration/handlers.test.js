/**
 * Integration tests for calculateMarginHandler
 *
 * Tests the full request → handler → result pipeline with a mocked DynamoDB
 * layer. No real AWS connection is required.
 *
 * Requirements: RF-02, RF-03, Req-5
 */

'use strict';

// ── Shared demo product ───────────────────────────────────────────────────────

/**
 * Café Mediano from the coffee-shop demo catalogue.
 *
 * Base metrics (no commission, so cost = costBase):
 *   costBase   = 800 + 150 + 400 = 1350
 *   commission = 0
 *   costTotal  = 1350
 *   profit     = 2500 - 1350 = 1150
 *   margin%    = (1150 / 2500) × 100 = 46%
 */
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

// ── Helper to build an API-Gateway-style Lambda event ─────────────────────────

function makeEvent(body) {
  return {
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' }
  };
}

// ── Mock the DynamoDB client module ───────────────────────────────────────────
//
// calculateMarginHandler imports `createDynamoDBClient` from '../../src/lib/dynamodbClient'.
// We replace that factory with a mock so no real AWS SDK calls are made.

jest.mock('../../src/lib/dynamodbClient', () => {
  const mockLoadProduct = jest.fn();
  return {
    createDynamoDBClient: jest.fn(() => ({ loadProduct: mockLoadProduct })),
    _mockLoadProduct: mockLoadProduct   // exported so tests can configure it
  };
});

// Also stub getConfig so env.js does not throw during the handler's
// optional threshold-loading block (step 4 in the handler).
jest.mock('../../src/config/env', () => ({
  getConfig: jest.fn(() => ({
    rentabilityThresholdSafe: 40,
    rentabilityThresholdCaution: 20
  }))
}));

// ── Resolve the handler and the shared mock after jest.mock() calls ───────────

const { handler } = require('../../src/handlers/calculateMarginHandler');
const { handler: promoHandler } = require('../../src/handlers/simulatePromotionHandler');
const { _mockLoadProduct: mockLoadProduct } = require('../../src/lib/dynamodbClient');

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Parse the response body and return both the status code and parsed object.
 *
 * @param {object} response - Lambda proxy response
 * @returns {{ statusCode: number, body: object }}
 */
function parseResponse(response) {
  return {
    statusCode: response.statusCode,
    body: JSON.parse(response.body)
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Suite 1: Base margin only (no promotion type)
// ─────────────────────────────────────────────────────────────────────────────

describe('calculateMarginHandler – base margin (no promotion)', () => {
  beforeEach(() => {
    mockLoadProduct.mockResolvedValue(CAFE_MEDIANO);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('returns HTTP 200 for a valid productId with no scenario', async () => {
    const event = makeEvent({ productId: 'cafe_mediano' });
    const res = await handler(event, {});
    expect(res.statusCode).toBe(200);
  });

  test('response body matches Result_Contract structure', async () => {
    const event = makeEvent({ productId: 'cafe_mediano' });
    const { body } = parseResponse(await handler(event, {}));

    // Top-level required fields
    expect(body).toHaveProperty('base');
    expect(body).toHaveProperty('scenario');
    expect(body).toHaveProperty('delta');
    expect(body).toHaveProperty('classification');
    expect(body).toHaveProperty('formulaVersion');
    expect(body).toHaveProperty('thresholdsUsed');
    expect(body).toHaveProperty('timestamp');
  });

  test('base sub-object has the required numeric fields', async () => {
    const event = makeEvent({ productId: 'cafe_mediano' });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.base).toHaveProperty('price');
    expect(body.base).toHaveProperty('cost');
    expect(body.base).toHaveProperty('profit');
    expect(body.base).toHaveProperty('marginPercent');
    expect(body.base).toHaveProperty('currency');
  });

  test('scenario sub-object has the required numeric fields', async () => {
    const event = makeEvent({ productId: 'cafe_mediano' });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.scenario).toHaveProperty('price');
    expect(body.scenario).toHaveProperty('cost');
    expect(body.scenario).toHaveProperty('profit');
    expect(body.scenario).toHaveProperty('marginPercent');
  });

  test('delta sub-object has profitPerUnit and marginPoints', async () => {
    const event = makeEvent({ productId: 'cafe_mediano' });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.delta).toHaveProperty('profitPerUnit');
    expect(body.delta).toHaveProperty('marginPoints');
  });

  test('base price equals product price', async () => {
    const event = makeEvent({ productId: 'cafe_mediano' });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.base.price).toBe(2500);
  });

  test('base cost equals sum of cost components (no commission)', async () => {
    const event = makeEvent({ productId: 'cafe_mediano' });
    const { body } = parseResponse(await handler(event, {}));

    // costBase = 800 + 150 + 400 = 1350; commission = 0; costTotal = 1350
    expect(body.base.cost).toBeCloseTo(1350, 2);
  });

  test('base profit equals price minus cost', async () => {
    const event = makeEvent({ productId: 'cafe_mediano' });
    const { body } = parseResponse(await handler(event, {}));

    // profit = 2500 - 1350 = 1150
    expect(body.base.profit).toBeCloseTo(1150, 2);
  });

  test('base marginPercent is approximately 46%', async () => {
    const event = makeEvent({ productId: 'cafe_mediano' });
    const { body } = parseResponse(await handler(event, {}));

    // margin = (1150 / 2500) × 100 = 46%
    expect(body.base.marginPercent).toBeCloseTo(46, 1);
  });

  test('classification is "profitable" for cafe_mediano (margin ≥ 40%)', async () => {
    const event = makeEvent({ productId: 'cafe_mediano' });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.classification).toBe('profitable');
  });

  test('thresholdsUsed reflects configured values', async () => {
    const event = makeEvent({ productId: 'cafe_mediano' });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.thresholdsUsed).toEqual({ safe: 40, caution: 20 });
  });

  test('base currency is ARS', async () => {
    const event = makeEvent({ productId: 'cafe_mediano' });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.base.currency).toBe('ARS');
  });

  test('formulaVersion is present and equals "1.0"', async () => {
    const event = makeEvent({ productId: 'cafe_mediano' });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.formulaVersion).toBe('1.0');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 2: Simple discount scenario
// ─────────────────────────────────────────────────────────────────────────────

describe('calculateMarginHandler – simple_discount scenario', () => {
  beforeEach(() => {
    mockLoadProduct.mockResolvedValue(CAFE_MEDIANO);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('returns HTTP 200 for a 20% discount', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'simple_discount',
      discountPercent: 20
    });
    const res = await handler(event, {});
    expect(res.statusCode).toBe(200);
  });

  test('scenario price reflects the applied discount', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'simple_discount',
      discountPercent: 20
    });
    const { body } = parseResponse(await handler(event, {}));

    // 2500 × (1 - 0.20) = 2000
    expect(body.scenario.price).toBeCloseTo(2000, 2);
  });

  test('scenario cost equals base cost (unchanged by discount)', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'simple_discount',
      discountPercent: 20
    });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.scenario.cost).toBeCloseTo(1350, 2);
  });

  test('scenario profit equals discounted price minus base cost', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'simple_discount',
      discountPercent: 20
    });
    const { body } = parseResponse(await handler(event, {}));

    // profit = 2000 - 1350 = 650
    expect(body.scenario.profit).toBeCloseTo(650, 2);
  });

  test('scenario marginPercent is approximately 32.5%', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'simple_discount',
      discountPercent: 20
    });
    const { body } = parseResponse(await handler(event, {}));

    // margin = (650 / 2000) × 100 = 32.5%
    expect(body.scenario.marginPercent).toBeCloseTo(32.5, 1);
  });

  test('classification is "profitable_reduced_margin" after 20% discount', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'simple_discount',
      discountPercent: 20
    });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.classification).toBe('profitable_reduced_margin');
  });

  test('delta.profitPerUnit equals scenario profit minus base profit', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'simple_discount',
      discountPercent: 20
    });
    const { body } = parseResponse(await handler(event, {}));

    // 650 - 1150 = -500
    expect(body.delta.profitPerUnit).toBeCloseTo(-500, 2);
  });

  test('delta.marginPoints reflects the percentage-point drop', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'simple_discount',
      discountPercent: 20
    });
    const { body } = parseResponse(await handler(event, {}));

    // 32.5% - 46% = -13.5 percentage points
    expect(body.delta.marginPoints).toBeCloseTo(-13.5, 1);
  });

  test('implicitly defaults to simple_discount when discountPercent is supplied', async () => {
    // promotionType is omitted — handler should infer simple_discount
    const event = makeEvent({
      productId: 'cafe_mediano',
      discountPercent: 10
    });
    const { body } = parseResponse(await handler(event, {}));

    // 2500 × 0.90 = 2250
    expect(body.scenario.price).toBeCloseTo(2250, 2);
  });

  test('a 0% discount produces the same result as the base margin', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'simple_discount',
      discountPercent: 0
    });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.scenario.price).toBeCloseTo(2500, 2);
    expect(body.delta.profitPerUnit).toBeCloseTo(0, 2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 3: 2x1 promotion scenario
// ─────────────────────────────────────────────────────────────────────────────

describe('calculateMarginHandler – 2x1 promotion', () => {
  beforeEach(() => {
    mockLoadProduct.mockResolvedValue(CAFE_MEDIANO);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('returns HTTP 200 for a 2x1 promotion', async () => {
    const event = makeEvent({ productId: 'cafe_mediano', promotionType: '2x1' });
    const res = await handler(event, {});
    expect(res.statusCode).toBe(200);
  });

  test('classification is "unprofitable" (operation cost exceeds revenue)', async () => {
    const event = makeEvent({ productId: 'cafe_mediano', promotionType: '2x1' });
    const { body } = parseResponse(await handler(event, {}));

    // operation: revenue = 2500, cost = 1350 × 2 = 2700 → profit = -200
    expect(body.classification).toBe('unprofitable');
  });

  test('scenario has negative profit (selling 2 units at the price of 1)', async () => {
    const event = makeEvent({ productId: 'cafe_mediano', promotionType: '2x1' });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.scenario.profit).toBeLessThan(0);
  });

  test('result includes additionalContext with promotionType "2x1"', async () => {
    const event = makeEvent({ productId: 'cafe_mediano', promotionType: '2x1' });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.additionalContext).toBeDefined();
    expect(body.additionalContext.promotionType).toBe('2x1');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 4: target_margin scenario
// ─────────────────────────────────────────────────────────────────────────────

describe('calculateMarginHandler – target_margin scenario', () => {
  beforeEach(() => {
    mockLoadProduct.mockResolvedValue(CAFE_MEDIANO);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('returns HTTP 200 for a valid target margin of 40%', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'target_margin',
      targetMarginPercent: 40
    });
    const res = await handler(event, {});
    expect(res.statusCode).toBe(200);
  });

  test('scenario price equals cost ÷ (1 - targetMargin%)', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'target_margin',
      targetMarginPercent: 40
    });
    const { body } = parseResponse(await handler(event, {}));

    // required_price = 1350 ÷ (1 - 0.40) = 1350 ÷ 0.60 = 2250
    expect(body.scenario.price).toBeCloseTo(2250, 2);
  });

  test('classification is "profitable" at a 40% target margin', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'target_margin',
      targetMarginPercent: 40
    });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.classification).toBe('profitable');
  });

  test('returns HTTP 400 when targetMarginPercent is missing for target_margin type', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'target_margin'
      // targetMarginPercent intentionally omitted
    });
    const res = await handler(event, {});
    expect(res.statusCode).toBe(400);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 5: Input validation – invalid discount (RF-02, Req-5)
// ─────────────────────────────────────────────────────────────────────────────

describe('calculateMarginHandler – invalid discount returns HTTP 400', () => {
  beforeEach(() => {
    mockLoadProduct.mockResolvedValue(CAFE_MEDIANO);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('discount of 150% returns HTTP 400', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'simple_discount',
      discountPercent: 150
    });
    const res = await handler(event, {});
    expect(res.statusCode).toBe(400);
  });

  test('error body for over-limit discount has error:true and VALIDATION_ERROR code', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      discountPercent: 150
    });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.error).toBe(true);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  test('error body includes field-level error for discountPercent', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      discountPercent: 150
    });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.errors).toBeDefined();
    expect(body.errors.discountPercent).toBeDefined();
  });

  test('negative discount (-10%) returns HTTP 400', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      discountPercent: -10
    });
    const res = await handler(event, {});
    expect(res.statusCode).toBe(400);
  });

  test('non-numeric discountPercent (string) returns HTTP 400', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      discountPercent: 'twenty'
    });
    const res = await handler(event, {});
    expect(res.statusCode).toBe(400);
  });

  test('invalid promotionType returns HTTP 400', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      promotionType: 'bogus_type'
    });
    const res = await handler(event, {});
    expect(res.statusCode).toBe(400);
  });

  test('DynamoDB is NOT called when discount validation fails', async () => {
    const event = makeEvent({
      productId: 'cafe_mediano',
      discountPercent: 200
    });
    await handler(event, {});
    // Validation rejects the request before the DB call
    expect(mockLoadProduct).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 6: Missing / unknown productId returns HTTP 404 (RF-03)
// ─────────────────────────────────────────────────────────────────────────────

describe('calculateMarginHandler – missing productId returns HTTP 404', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('unknown productId returns HTTP 404', async () => {
    mockLoadProduct.mockRejectedValue({
      error: true,
      code: 'PRODUCT_NOT_FOUND',
      message: 'Product "unknown_product" was not found'
    });

    const event = makeEvent({ productId: 'unknown_product' });
    const res = await handler(event, {});
    expect(res.statusCode).toBe(404);
  });

  test('error body for unknown product has error:true and PRODUCT_NOT_FOUND code', async () => {
    mockLoadProduct.mockRejectedValue({
      error: true,
      code: 'PRODUCT_NOT_FOUND',
      message: 'Product "ghost" was not found'
    });

    const event = makeEvent({ productId: 'ghost' });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.error).toBe(true);
    expect(body.code).toBe('PRODUCT_NOT_FOUND');
  });

  test('error message references the requested productId', async () => {
    mockLoadProduct.mockRejectedValue({
      error: true,
      code: 'PRODUCT_NOT_FOUND',
      message: 'Product "ghost" was not found'
    });

    const event = makeEvent({ productId: 'ghost' });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.message).toContain('ghost');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 7: Missing request body fields
// ─────────────────────────────────────────────────────────────────────────────

describe('calculateMarginHandler – malformed requests', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('missing body returns HTTP 400', async () => {
    const res = await handler({ headers: {} }, {});
    expect(res.statusCode).toBe(400);
  });

  test('body without productId returns HTTP 400', async () => {
    const event = makeEvent({ discountPercent: 10 });
    const res = await handler(event, {});
    expect(res.statusCode).toBe(400);
  });

  test('body with non-string productId returns HTTP 400', async () => {
    const event = makeEvent({ productId: 42 });
    const res = await handler(event, {});
    expect(res.statusCode).toBe(400);
  });

  test('invalid JSON body returns HTTP 400', async () => {
    const res = await handler({ body: '{ not valid json' }, {});
    expect(res.statusCode).toBe(400);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 8: DynamoDB service failures return HTTP 503
// ─────────────────────────────────────────────────────────────────────────────

describe('calculateMarginHandler – DynamoDB service failures', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('DYNAMODB_UNAVAILABLE error returns HTTP 503', async () => {
    mockLoadProduct.mockRejectedValue({
      error: true,
      code: 'DYNAMODB_UNAVAILABLE',
      message: 'Database is temporarily overloaded. Please try again in a moment.'
    });

    const event = makeEvent({ productId: 'cafe_mediano' });
    const res = await handler(event, {});
    expect(res.statusCode).toBe(503);
  });

  test('503 body has SERVICE_UNAVAILABLE code', async () => {
    mockLoadProduct.mockRejectedValue({
      error: true,
      code: 'DYNAMODB_UNAVAILABLE',
      message: 'Database error'
    });

    const event = makeEvent({ productId: 'cafe_mediano' });
    const { body } = parseResponse(await handler(event, {}));

    expect(body.code).toBe('SERVICE_UNAVAILABLE');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 9: Product with commission (commission included in cost)
// ─────────────────────────────────────────────────────────────────────────────

describe('calculateMarginHandler – product with commission', () => {
  const PRODUCT_WITH_COMMISSION = {
    productId: 'producto_con_comision',
    name: 'Producto con Comisión',
    price: 3000,
    costInsumos: 800,
    costEmpaque: 200,
    costOperativo: 500,
    commissionPercent: 10,  // 10% of 3000 = 300
    commissionFixed: 50,
    currency: 'ARS'
  };

  beforeEach(() => {
    mockLoadProduct.mockResolvedValue(PRODUCT_WITH_COMMISSION);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('returns HTTP 200', async () => {
    const event = makeEvent({ productId: 'producto_con_comision' });
    const res = await handler(event, {});
    expect(res.statusCode).toBe(200);
  });

  test('cost includes commission', async () => {
    const event = makeEvent({ productId: 'producto_con_comision' });
    const { body } = parseResponse(await handler(event, {}));

    // costBase  = 800 + 200 + 500 = 1500
    // commission = 3000 × 0.10 + 50 = 350
    // costTotal  = 1500 + 350 = 1850
    expect(body.base.cost).toBeCloseTo(1850, 2);
  });

  test('profit equals price minus total cost including commission', async () => {
    const event = makeEvent({ productId: 'producto_con_comision' });
    const { body } = parseResponse(await handler(event, {}));

    // profit = 3000 - 1850 = 1150
    expect(body.base.profit).toBeCloseTo(1150, 2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 10: simulatePromotionHandler – 2x1 promotion (RF-06, Req-6)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 2x1 mechanics for Café Mediano (no commission):
 *
 *   costBase = 800 + 150 + 400 = 1350
 *   commission = 0  →  costTotal = 1350
 *   base profit = 2500 − 1350 = 1150
 *   base margin = (1150 / 2500) × 100 = 46%
 *
 *   operation:
 *     revenue  = 1 × 2500 = 2500   (customer pays for one unit)
 *     cost     = 2 × 1350 = 2700   (business delivers two units)
 *     profit   = 2500 − 2700 = −200
 *     avg profit/unit = −200 / 2 = −100
 *     margin   = (−200 / 2500) × 100 = −8%  → "unprofitable"
 */

describe('simulatePromotionHandler – 2x1 promotion (RF-06, Req-6)', () => {
  const CAFE_2X1 = {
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

  beforeEach(() => {
    mockLoadProduct.mockResolvedValue(CAFE_2X1);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('returns HTTP 200 for a valid 2x1 request', async () => {
    const event = makeEvent({ promotionType: '2x1', productId: 'cafe_mediano' });
    const res = await promoHandler(event, {});
    expect(res.statusCode).toBe(200);
  });

  test('response body matches Result_Contract structure', async () => {
    const event = makeEvent({ promotionType: '2x1', productId: 'cafe_mediano' });
    const body = JSON.parse((await promoHandler(event, {})).body);

    expect(body).toHaveProperty('base');
    expect(body).toHaveProperty('scenario');
    expect(body).toHaveProperty('delta');
    expect(body).toHaveProperty('classification');
    expect(body).toHaveProperty('formulaVersion');
    expect(body).toHaveProperty('thresholdsUsed');
    expect(body).toHaveProperty('timestamp');
  });

  test('base reflects current single-unit metrics', async () => {
    const event = makeEvent({ promotionType: '2x1', productId: 'cafe_mediano' });
    const { base } = JSON.parse((await promoHandler(event, {})).body);

    expect(base.price).toBeCloseTo(2500, 2);
    expect(base.cost).toBeCloseTo(1350, 2);
    expect(base.profit).toBeCloseTo(1150, 2);
    expect(base.marginPercent).toBeCloseTo(46, 1);
    expect(base.currency).toBe('ARS');
  });

  test('operation revenue equals single unit price (customer pays for one)', async () => {
    const event = makeEvent({ promotionType: '2x1', productId: 'cafe_mediano' });
    const { additionalContext } = JSON.parse((await promoHandler(event, {})).body);

    // transactionMetrics.operationRevenue = 1 × price = 2500
    expect(additionalContext.transactionMetrics.operationRevenue).toBeCloseTo(2500, 2);
  });

  test('operation cost equals 2 × unit cost base', async () => {
    const event = makeEvent({ promotionType: '2x1', productId: 'cafe_mediano' });
    const { additionalContext } = JSON.parse((await promoHandler(event, {})).body);

    // cost = costBase × 2 = 1350 × 2 = 2700
    expect(additionalContext.transactionMetrics.operationCost).toBeCloseTo(2700, 2);
  });

  test('operation profit is negative (cost exceeds revenue)', async () => {
    const event = makeEvent({ promotionType: '2x1', productId: 'cafe_mediano' });
    const { additionalContext } = JSON.parse((await promoHandler(event, {})).body);

    // profit = 2500 − 2700 = −200
    expect(additionalContext.transactionMetrics.operationProfit).toBeCloseTo(-200, 2);
  });

  test('scenario profit is average profit per unit (operation profit ÷ 2)', async () => {
    const event = makeEvent({ promotionType: '2x1', productId: 'cafe_mediano' });
    const { scenario } = JSON.parse((await promoHandler(event, {})).body);

    // averageProfitPerUnit = −200 / 2 = −100
    expect(scenario.profit).toBeCloseTo(-100, 2);
  });

  test('classification is "unprofitable" (operation margin < 0)', async () => {
    const event = makeEvent({ promotionType: '2x1', productId: 'cafe_mediano' });
    const body = JSON.parse((await promoHandler(event, {})).body);

    expect(body.classification).toBe('unprofitable');
  });

  test('additionalContext identifies promotion type and unit counts', async () => {
    const event = makeEvent({ promotionType: '2x1', productId: 'cafe_mediano' });
    const body = JSON.parse((await promoHandler(event, {})).body);

    expect(body.additionalContext.promotionType).toBe('2x1');
    expect(body.additionalContext.transactionMetrics.unitsDelivered).toBe(2);
    expect(body.additionalContext.transactionMetrics.unitsCharged).toBe(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 11: simulatePromotionHandler – combo with two products (RF-07, Req-7)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Combo mechanics (1 × Café Mediano + 1 × Medialuna, 10% discount):
 *
 *   Café Mediano:  price=2500, costBase=1350, profit=1150
 *   Medialuna:     price=1500, costBase=600,  profit=900
 *
 *   base (no discount):
 *     baseTotalRevenue = 2500 + 1500 = 4000
 *     baseTotalCost    = 1350 + 600  = 1950
 *     baseTotalProfit  = 1150 + 900  = 2050
 *     baseMargin       = (2050 / 4000) × 100 = 51.25%
 *
 *   combo (10% discount applied to revenue):
 *     comboRevenue = 4000 × 0.90 = 3600
 *     comboCost    = 1950   (unchanged)
 *     comboProfit  = 3600 − 1950 = 1650
 *     comboMargin  = (1650 / 3600) × 100 ≈ 45.83%  → "profitable"
 *
 *   delta.profitPerUnit = 1650 − 2050 = −400
 */

describe('simulatePromotionHandler – combo with two products (RF-07, Req-7)', () => {
  const CAFE_COMBO = {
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

  const MEDIALUNA_COMBO = {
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

  beforeEach(() => {
    // Sequential: first call returns café, second returns medialuna
    mockLoadProduct
      .mockResolvedValueOnce(CAFE_COMBO)
      .mockResolvedValueOnce(MEDIALUNA_COMBO);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  test('returns HTTP 200 for a valid combo request', async () => {
    const event = makeEvent({
      promotionType: 'combo',
      productIds: ['cafe_mediano', 'medialuna'],
      quantities: [1, 1],
      comboDiscountPercent: 10
    });
    const res = await promoHandler(event, {});
    expect(res.statusCode).toBe(200);
  });

  test('response body matches Result_Contract structure', async () => {
    const event = makeEvent({
      promotionType: 'combo',
      productIds: ['cafe_mediano', 'medialuna'],
      quantities: [1, 1],
      comboDiscountPercent: 10
    });
    const body = JSON.parse((await promoHandler(event, {})).body);

    expect(body).toHaveProperty('base');
    expect(body).toHaveProperty('scenario');
    expect(body).toHaveProperty('delta');
    expect(body).toHaveProperty('classification');
    expect(body).toHaveProperty('formulaVersion');
    expect(body).toHaveProperty('thresholdsUsed');
  });

  test('scenario price equals total revenue after 10% combo discount', async () => {
    const event = makeEvent({
      promotionType: 'combo',
      productIds: ['cafe_mediano', 'medialuna'],
      quantities: [1, 1],
      comboDiscountPercent: 10
    });
    const { scenario } = JSON.parse((await promoHandler(event, {})).body);

    // comboRevenue = (2500 + 1500) × 0.90 = 3600
    expect(scenario.price).toBeCloseTo(3600, 2);
  });

  test('scenario cost equals sum of individual unit costs (unchanged by discount)', async () => {
    const event = makeEvent({
      promotionType: 'combo',
      productIds: ['cafe_mediano', 'medialuna'],
      quantities: [1, 1],
      comboDiscountPercent: 10
    });
    const { scenario } = JSON.parse((await promoHandler(event, {})).body);

    // comboCost = 1350 + 600 = 1950
    expect(scenario.cost).toBeCloseTo(1950, 2);
  });

  test('scenario profit equals combo revenue minus combo cost', async () => {
    const event = makeEvent({
      promotionType: 'combo',
      productIds: ['cafe_mediano', 'medialuna'],
      quantities: [1, 1],
      comboDiscountPercent: 10
    });
    const { scenario } = JSON.parse((await promoHandler(event, {})).body);

    // comboProfit = 3600 − 1950 = 1650
    expect(scenario.profit).toBeCloseTo(1650, 2);
  });

  test('scenario marginPercent is approximately 45.83%', async () => {
    const event = makeEvent({
      promotionType: 'combo',
      productIds: ['cafe_mediano', 'medialuna'],
      quantities: [1, 1],
      comboDiscountPercent: 10
    });
    const { scenario } = JSON.parse((await promoHandler(event, {})).body);

    // (1650 / 3600) × 100 ≈ 45.83%
    expect(scenario.marginPercent).toBeCloseTo(45.83, 1);
  });

  test('classification is "profitable" (combo margin ≥ 40%)', async () => {
    const event = makeEvent({
      promotionType: 'combo',
      productIds: ['cafe_mediano', 'medialuna'],
      quantities: [1, 1],
      comboDiscountPercent: 10
    });
    const body = JSON.parse((await promoHandler(event, {})).body);

    expect(body.classification).toBe('profitable');
  });

  test('additionalContext includes itemized breakdown with two entries', async () => {
    const event = makeEvent({
      promotionType: 'combo',
      productIds: ['cafe_mediano', 'medialuna'],
      quantities: [1, 1],
      comboDiscountPercent: 10
    });
    const body = JSON.parse((await promoHandler(event, {})).body);

    expect(body.additionalContext.promotionType).toBe('combo');
    expect(body.additionalContext.itemized).toHaveLength(2);
    expect(body.additionalContext.comboDiscountPercent).toBe(10);
  });

  test('base reflects combined single-unit revenue and cost before discount', async () => {
    const event = makeEvent({
      promotionType: 'combo',
      productIds: ['cafe_mediano', 'medialuna'],
      quantities: [1, 1],
      comboDiscountPercent: 10
    });
    const { base } = JSON.parse((await promoHandler(event, {})).body);

    // baseTotalRevenue = 4000, baseTotalCost = 1950, baseTotalProfit = 2050
    expect(base.price).toBeCloseTo(4000, 2);
    expect(base.cost).toBeCloseTo(1950, 2);
    expect(base.profit).toBeCloseTo(2050, 2);
  });

  test('delta.profitPerUnit is combo profit minus base profit', async () => {
    const event = makeEvent({
      promotionType: 'combo',
      productIds: ['cafe_mediano', 'medialuna'],
      quantities: [1, 1],
      comboDiscountPercent: 10
    });
    const { delta } = JSON.parse((await promoHandler(event, {})).body);

    // 1650 − 2050 = −400
    expect(delta.profitPerUnit).toBeCloseTo(-400, 2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 12: simulatePromotionHandler – missing product returns HTTP 404
// ─────────────────────────────────────────────────────────────────────────────

describe('simulatePromotionHandler – missing product returns HTTP 404', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  test('2x1 with unknown productId returns HTTP 404', async () => {
    mockLoadProduct.mockRejectedValue({
      error: true,
      code: 'PRODUCT_NOT_FOUND',
      message: 'Product "ghost_product" was not found'
    });

    const event = makeEvent({ promotionType: '2x1', productId: 'ghost_product' });
    const res = await promoHandler(event, {});

    expect(res.statusCode).toBe(404);
  });

  test('error body for unknown 2x1 product has error:true and PRODUCT_NOT_FOUND code', async () => {
    mockLoadProduct.mockRejectedValue({
      error: true,
      code: 'PRODUCT_NOT_FOUND',
      message: 'Product "ghost_product" was not found'
    });

    const event = makeEvent({ promotionType: '2x1', productId: 'ghost_product' });
    const body = JSON.parse((await promoHandler(event, {})).body);

    expect(body.error).toBe(true);
    expect(body.code).toBe('PRODUCT_NOT_FOUND');
  });

  test('error message references the requested productId', async () => {
    mockLoadProduct.mockRejectedValue({
      error: true,
      code: 'PRODUCT_NOT_FOUND',
      message: 'Product "ghost_product" was not found'
    });

    const event = makeEvent({ promotionType: '2x1', productId: 'ghost_product' });
    const body = JSON.parse((await promoHandler(event, {})).body);

    expect(body.message).toContain('ghost_product');
  });

  test('combo with one unknown productId returns HTTP 404', async () => {
    mockLoadProduct
      .mockResolvedValueOnce({
        productId: 'cafe_mediano',
        name: 'Café Mediano',
        price: 2500,
        costInsumos: 800,
        costEmpaque: 150,
        costOperativo: 400,
        commissionPercent: 0,
        commissionFixed: 0,
        currency: 'ARS'
      })
      .mockRejectedValueOnce({
        error: true,
        code: 'PRODUCT_NOT_FOUND',
        message: 'Product "ghost_item" was not found'
      });

    const event = makeEvent({
      promotionType: 'combo',
      productIds: ['cafe_mediano', 'ghost_item'],
      quantities: [1, 1]
    });
    const res = await promoHandler(event, {});

    expect(res.statusCode).toBe(404);
    const body = JSON.parse(res.body);
    expect(body.error).toBe(true);
    expect(body.code).toBe('PRODUCT_NOT_FOUND');
  });
});
