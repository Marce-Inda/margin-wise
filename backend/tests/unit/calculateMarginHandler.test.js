/**
 * Unit tests for calculateMarginHandler
 *
 * Validates: RF-02, RF-03, RF-05, Req-5 AC-3, Req-3 AC-4
 */

'use strict';

// ── Mocks ──────────────────────────────────────────────────────────────────

jest.mock('../../src/lib/dynamodbClient');
jest.mock('../../src/config/env', () => ({
  getConfig: () => ({
    bedrockModelId: 'anthropic.claude-3-haiku-20240307-v1:0',
    dynamodbTableName: 'marginwise-products-dev',
    dynamodbScenariosTable: 'marginwise-scenarios-dev',
    dynamodbConfigTable: 'marginwise-config-dev',
    awsRegion: 'us-east-1',
    frontendUrl: 'http://localhost:3000',
    rentabilityThresholdSafe: 40,
    rentabilityThresholdCaution: 20,
    logLevel: 'info',
    environment: 'dev'
  })
}));

const { createDynamoDBClient } = require('../../src/lib/dynamodbClient');
const { handler } = require('../../src/handlers/calculateMarginHandler');

// ── Fixtures ───────────────────────────────────────────────────────────────

/**
 * Café Mediano: price 2500, total cost 1350, margin 46%
 *   costBase = 800 + 150 + 400 = 1350
 *   commission = 0
 *   profit = 2500 - 1350 = 1150
 *   marginPercent = (1150 / 2500) * 100 = 46%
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

const mockContext = { awsRequestId: 'test-request-id' };

function makeEvent(body) {
  return {
    httpMethod: 'POST',
    body: body === undefined ? null : JSON.stringify(body)
  };
}

// ── Setup ──────────────────────────────────────────────────────────────────

describe('calculateMarginHandler', () => {
  let mockLoadProduct;

  beforeEach(() => {
    jest.clearAllMocks();

    mockLoadProduct = jest.fn().mockResolvedValue(CAFE_MEDIANO);
    createDynamoDBClient.mockReturnValue({ loadProduct: mockLoadProduct });
  });

  // ── 1. Missing / malformed body ────────────────────────────────────────────

  describe('400 Bad Request — missing or malformed body', () => {
    it('returns 400 when body is absent', async () => {
      const result = await handler({ body: null }, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('MISSING_BODY');
    });

    it('returns 400 for malformed JSON', async () => {
      const result = await handler({ body: '{bad json}' }, mockContext);

      expect(result.statusCode).toBe(400);
      expect(JSON.parse(result.body).code).toBe('INVALID_JSON');
    });

    it('returns 400 when productId is missing', async () => {
      const result = await handler(makeEvent({ discountPercent: 10 }), mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.code).toBe('VALIDATION_ERROR');
      expect(body.errors.productId).toBeDefined();
    });

    it('accepts body passed as a parsed object (non-string)', async () => {
      const result = await handler(
        { body: { productId: 'cafe_mediano' } },
        mockContext
      );
      expect(result.statusCode).toBe(200);
    });
  });

  // ── 2. Field-level validation errors ──────────────────────────────────────

  describe('400 Bad Request — field-level validation', () => {
    it('rejects discountPercent below 0', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', discountPercent: -1 }),
        mockContext
      );

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.errors.discountPercent).toBeDefined();
    });

    it('rejects discountPercent above 100', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', discountPercent: 101 }),
        mockContext
      );

      expect(result.statusCode).toBe(400);
      expect(JSON.parse(result.body).errors.discountPercent).toBeDefined();
    });

    it('rejects invalid promotionType', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', promotionType: 'unknown_type' }),
        mockContext
      );

      expect(result.statusCode).toBe(400);
      expect(JSON.parse(result.body).errors.promotionType).toBeDefined();
    });

    it('rejects quantity below 1', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', quantity: 0 }),
        mockContext
      );

      expect(result.statusCode).toBe(400);
      expect(JSON.parse(result.body).errors.quantity).toBeDefined();
    });

    it('rejects non-integer quantity', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', quantity: 1.5 }),
        mockContext
      );

      expect(result.statusCode).toBe(400);
      expect(JSON.parse(result.body).errors.quantity).toBeDefined();
    });

    it('rejects targetMarginPercent of 100 (impossible)', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', promotionType: 'target_margin', targetMarginPercent: 100 }),
        mockContext
      );

      expect(result.statusCode).toBe(400);
    });

    it('does not call loadProduct when inputs are invalid', async () => {
      await handler(makeEvent({ productId: 'cafe_mediano', discountPercent: -5 }), mockContext);
      expect(mockLoadProduct).not.toHaveBeenCalled();
    });

    it('target_margin without targetMarginPercent returns 400', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', promotionType: 'target_margin' }),
        mockContext
      );

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.errors.targetMarginPercent).toBeDefined();
    });
  });

  // ── 3. Product not found ───────────────────────────────────────────────────

  describe('404 Not Found', () => {
    it('returns 404 when product does not exist in DynamoDB', async () => {
      mockLoadProduct.mockRejectedValueOnce({
        error: true,
        code: 'PRODUCT_NOT_FOUND',
        message: 'Product "unknown" was not found'
      });

      const result = await handler(makeEvent({ productId: 'unknown' }), mockContext);

      expect(result.statusCode).toBe(404);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('PRODUCT_NOT_FOUND');
    });
  });

  // ── 4. Base margin (no promotion) ─────────────────────────────────────────

  describe('200 OK — base margin only', () => {
    it('returns 200 with a Result_Contract when no promotionType is given', async () => {
      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.base).toBeDefined();
      expect(body.scenario).toBeDefined();
      expect(body.classification).toBeDefined();
      expect(body.delta).toBeDefined();
      expect(body.formulaVersion).toBeDefined();
      expect(body.timestamp).toBeDefined();
    });

    it('base.price equals the product price', async () => {
      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);
      expect(JSON.parse(result.body).base.price).toBe(2500);
    });

    it('base marginPercent is approximately 46% for Café Mediano', async () => {
      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);
      const body = JSON.parse(result.body);
      expect(body.base.marginPercent).toBeCloseTo(46, 0);
    });

    it('classifies Café Mediano as "profitable" (margin ≥ 40%)', async () => {
      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);
      expect(JSON.parse(result.body).classification).toBe('profitable');
    });

    it('delta is zero for base-only result', async () => {
      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);
      const { delta } = JSON.parse(result.body);
      expect(delta.profitPerUnit).toBe(0);
      expect(delta.marginPoints).toBe(0);
    });
  });

  // ── 5. simple_discount promotion ──────────────────────────────────────────

  describe('200 OK — simple_discount', () => {
    it('returns a Result_Contract for a 20% discount', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', discountPercent: 20 }),
        mockContext
      );

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.base).toBeDefined();
      expect(body.scenario).toBeDefined();
    });

    it('scenario.price is 2000 after a 20% discount on 2500', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', discountPercent: 20 }),
        mockContext
      );
      const body = JSON.parse(result.body);
      // 2500 * (1 - 0.20) = 2000
      expect(Number(body.scenario.price)).toBeCloseTo(2000, 0);
    });

    it('delta.profitPerUnit is negative when a discount reduces profit', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', discountPercent: 20 }),
        mockContext
      );
      expect(JSON.parse(result.body).delta.profitPerUnit).toBeLessThan(0);
    });

    it('explicit promotionType simple_discount works the same as implicit', async () => {
      const implicit = await handler(
        makeEvent({ productId: 'cafe_mediano', discountPercent: 20 }),
        mockContext
      );
      const explicit = await handler(
        makeEvent({ productId: 'cafe_mediano', discountPercent: 20, promotionType: 'simple_discount' }),
        mockContext
      );

      expect(JSON.parse(implicit.body).scenario.price).toEqual(JSON.parse(explicit.body).scenario.price);
    });

    it('0% discount yields scenario equal to base', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', discountPercent: 0, promotionType: 'simple_discount' }),
        mockContext
      );
      const body = JSON.parse(result.body);
      expect(body.delta.profitPerUnit).toBeCloseTo(0, 2);
      expect(body.delta.marginPoints).toBeCloseTo(0, 2);
    });

    it('classifies as unprofitable for a heavy discount reducing margin below 20%', async () => {
      // At 70% discount on 2500 → price 750, cost still 1350 → profit -600 → loss
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', discountPercent: 70 }),
        mockContext
      );
      expect(JSON.parse(result.body).classification).toBe('unprofitable');
    });
  });

  // ── 6. 2x1 promotion ──────────────────────────────────────────────────────

  describe('200 OK — 2x1 promotion', () => {
    it('returns a Result_Contract for a 2x1 promotion', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', promotionType: '2x1' }),
        mockContext
      );

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.classification).toBeDefined();
      expect(body.delta).toBeDefined();
    });

    it('classifies as unprofitable: cost 2×1350=2700 > revenue 2500', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', promotionType: '2x1' }),
        mockContext
      );
      expect(JSON.parse(result.body).classification).toBe('unprofitable');
    });

    it('includes additionalContext with promotionType "2x1"', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', promotionType: '2x1' }),
        mockContext
      );
      const body = JSON.parse(result.body);
      expect(body.additionalContext).toBeDefined();
      expect(body.additionalContext.promotionType).toBe('2x1');
    });
  });

  // ── 7. target_margin promotion ────────────────────────────────────────────

  describe('200 OK — target_margin', () => {
    it('returns a Result_Contract for target margin of 40%', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', promotionType: 'target_margin', targetMarginPercent: 40 }),
        mockContext
      );

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.scenario).toBeDefined();
    });

    it('scenario.price is approximately 2250 to achieve 40% margin on cost 1350', async () => {
      // price = 1350 / (1 - 0.40) = 1350 / 0.60 = 2250
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', promotionType: 'target_margin', targetMarginPercent: 40 }),
        mockContext
      );
      const body = JSON.parse(result.body);
      expect(Number(body.scenario.price)).toBeCloseTo(2250, 0);
    });

    it('classifies as "profitable" when target is 40%', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', promotionType: 'target_margin', targetMarginPercent: 40 }),
        mockContext
      );
      expect(JSON.parse(result.body).classification).toBe('profitable');
    });

    it('includes additionalContext with targetMarginPercent', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', promotionType: 'target_margin', targetMarginPercent: 40 }),
        mockContext
      );
      const body = JSON.parse(result.body);
      expect(body.additionalContext.targetMarginPercent).toBe(40);
    });
  });

  // ── 8. combo is redirected ────────────────────────────────────────────────

  describe('400 — combo promotion redirected', () => {
    it('returns 400 for combo promotionType (handled by simulatePromotionHandler)', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', promotionType: 'combo' }),
        mockContext
      );

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.code).toBe('UNSUPPORTED_PROMOTION_TYPE');
    });
  });

  // ── 9. Result_Contract structure (Req-5 AC-3) ────────────────────────────

  describe('Result_Contract structure', () => {
    it('includes base, scenario, classification, delta, formulaVersion, timestamp', async () => {
      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);
      const body = JSON.parse(result.body);

      expect(body.base).toBeDefined();
      expect(body.scenario).toBeDefined();
      expect(body.classification).toBeDefined();
      expect(body.delta).toBeDefined();
      expect(body.formulaVersion).toBeDefined();
      expect(body.timestamp).toBeDefined();
    });

    it('base contains price, cost, profit, marginPercent', async () => {
      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);
      const { base } = JSON.parse(result.body);

      expect(base.price).toBeDefined();
      expect(base.cost).toBeDefined();
      expect(base.profit).toBeDefined();
      expect(base.marginPercent).toBeDefined();
    });

    it('delta contains profitPerUnit and marginPoints', async () => {
      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);
      const { delta } = JSON.parse(result.body);

      expect(delta.profitPerUnit).toBeDefined();
      expect(delta.marginPoints).toBeDefined();
    });

    it('timestamp is a valid ISO 8601 string', async () => {
      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);
      const { timestamp } = JSON.parse(result.body);

      expect(new Date(timestamp).toISOString()).toBe(timestamp);
    });

    it('thresholdsUsed reflects configured thresholds', async () => {
      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);
      const { thresholdsUsed } = JSON.parse(result.body);

      expect(thresholdsUsed.safe).toBe(40);
      expect(thresholdsUsed.caution).toBe(20);
    });
  });

  // ── 10. HTTP response structure ───────────────────────────────────────────

  describe('HTTP response structure', () => {
    it('includes Content-Type: application/json', async () => {
      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);
      expect(result.headers['Content-Type']).toBe('application/json');
    });

    it('includes CORS Access-Control-Allow-Origin header', async () => {
      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);
      expect(result.headers['Access-Control-Allow-Origin']).toBe('*');
    });

    it('body is always valid JSON', async () => {
      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);
      expect(() => JSON.parse(result.body)).not.toThrow();
    });
  });

  // ── 11. Comparison mode (Req-4 AC-1, AC-4, AC-5) ────────────────────────

  describe('200 OK — comparison mode (scenarios array)', () => {
    it('returns a scenarios array with one Result_Contract per scenario', async () => {
      const result = await handler(
        makeEvent({
          productId: 'cafe_mediano',
          scenarios: [
            { promotionType: 'simple_discount', discountPercent: 20 },
            { promotionType: '2x1' }
          ]
        }),
        mockContext
      );

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(Array.isArray(body.scenarios)).toBe(true);
      expect(body.scenarios).toHaveLength(2);
    });

    it('each scenario element is a valid Result_Contract', async () => {
      const result = await handler(
        makeEvent({
          productId: 'cafe_mediano',
          scenarios: [
            { promotionType: 'simple_discount', discountPercent: 10 },
            { promotionType: 'simple_discount', discountPercent: 30 }
          ]
        }),
        mockContext
      );

      const { scenarios } = JSON.parse(result.body);
      for (const s of scenarios) {
        expect(s.base).toBeDefined();
        expect(s.scenario).toBeDefined();
        expect(s.classification).toBeDefined();
        expect(s.delta).toBeDefined();
        expect(s.formulaVersion).toBeDefined();
        expect(s.timestamp).toBeDefined();
      }
    });

    it('single-scenario response contract is unchanged (no scenarios key)', async () => {
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', discountPercent: 20 }),
        mockContext
      );

      const body = JSON.parse(result.body);
      expect(body.scenarios).toBeUndefined();
      expect(body.base).toBeDefined();
      expect(body.scenario).toBeDefined();
    });

    it('top-level promotionType is ignored when scenarios array is present', async () => {
      // top-level has discountPercent 50, but scenarios override with 10 and 20
      const result = await handler(
        makeEvent({
          productId: 'cafe_mediano',
          discountPercent: 50,
          scenarios: [
            { promotionType: 'simple_discount', discountPercent: 10 },
            { promotionType: 'simple_discount', discountPercent: 20 }
          ]
        }),
        mockContext
      );

      expect(result.statusCode).toBe(200);
      const { scenarios } = JSON.parse(result.body);
      // scenario[0] price should be 2500*(1-0.10)=2250, not 2500*(1-0.50)=1250
      expect(Number(scenarios[0].scenario.price)).toBeCloseTo(2250, 0);
      expect(Number(scenarios[1].scenario.price)).toBeCloseTo(2000, 0);
    });

    it('base.price is consistent across all scenarios (same product)', async () => {
      const result = await handler(
        makeEvent({
          productId: 'cafe_mediano',
          scenarios: [
            { promotionType: 'simple_discount', discountPercent: 10 },
            { promotionType: 'simple_discount', discountPercent: 30 }
          ]
        }),
        mockContext
      );

      const { scenarios } = JSON.parse(result.body);
      expect(scenarios[0].base.price).toBe(scenarios[1].base.price);
    });

    it('returns 400 when a scenario has invalid discountPercent', async () => {
      const result = await handler(
        makeEvent({
          productId: 'cafe_mediano',
          scenarios: [
            { promotionType: 'simple_discount', discountPercent: 20 },
            { promotionType: 'simple_discount', discountPercent: 150 }
          ]
        }),
        mockContext
      );

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.scenarioIndex).toBe(1);
    });

    it('returns 400 (not partial) when one scenario fails calculation', async () => {
      // target_margin without targetMarginPercent will fail inside runSingleScenario
      const result = await handler(
        makeEvent({
          productId: 'cafe_mediano',
          scenarios: [
            { promotionType: 'simple_discount', discountPercent: 10 },
            { promotionType: 'target_margin' }  // missing targetMarginPercent
          ]
        }),
        mockContext
      );

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      // No partial results — scenarios key must not be present
      expect(body.scenarios).toBeUndefined();
    });

    it('handles a single-element scenarios array', async () => {
      const result = await handler(
        makeEvent({
          productId: 'cafe_mediano',
          scenarios: [{ promotionType: 'simple_discount', discountPercent: 15 }]
        }),
        mockContext
      );

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.scenarios).toHaveLength(1);
    });

    it('passes quantity from top-level body to each scenario', async () => {
      // quantity in body should be forwarded; validation should still pass
      const result = await handler(
        makeEvent({
          productId: 'cafe_mediano',
          quantity: 30,
          scenarios: [
            { promotionType: 'simple_discount', discountPercent: 10 }
          ]
        }),
        mockContext
      );

      expect(result.statusCode).toBe(200);
    });
  });

  // ── 12. Bedrock independence (Req-7.1, 7.2, 7.3) ────────────────────────
  //
  // calculateMarginHandler is the pure financial-engine path.  Bedrock is
  // never imported or called here.  This section verifies that the handler
  // produces a valid Result_Contract even when no Bedrock mock is registered,
  // which is the structural guarantee that the structured-form fallback works
  // end-to-end regardless of Bedrock availability.

  describe('Bedrock independence — structured form fallback', () => {
    it('returns a full Result_Contract with only DynamoDB mocked (no Bedrock mock required)', async () => {
      // No jest.mock('../../src/lib/bedrockClient') is registered anywhere in
      // this test file.  If the handler imported bedrockClient, calling it
      // without a mock would either throw or return undefined.  A successful
      // HTTP 200 with all required fields proves the handler never reaches
      // Bedrock.
      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.base).toBeDefined();
      expect(body.scenario).toBeDefined();
      expect(body.classification).toBeDefined();
      expect(body.delta).toBeDefined();
      expect(body.formulaVersion).toBeDefined();
      expect(body.timestamp).toBeDefined();
    });

    it('does not require a bedrockClient mock — the module is never imported by this handler', () => {
      // Inspect the handler module's require cache to confirm bedrockClient
      // is not among its dependencies.
      const handlerModule = require.resolve('../../src/handlers/calculateMarginHandler');
      const handlerSource = require('fs').readFileSync(handlerModule, 'utf8');

      expect(handlerSource).not.toMatch(/bedrockClient/);
    });

    it('discount scenario (simulated form POST) returns HTTP 200 without Bedrock', async () => {
      // Simulates what the frontend form sends to /calculate when the user
      // picks a discount — equivalent to POST /api/scenarios/discount with
      // Bedrock unavailable.
      const result = await handler(
        makeEvent({ productId: 'cafe_mediano', discountPercent: 20 }),
        mockContext
      );

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.base.price).toBe(2500);
      expect(Number(body.scenario.price)).toBeCloseTo(2000, 0);
      expect(body.classification).toBeDefined();
      expect(body.delta.profitPerUnit).toBeLessThan(0);
    });
  });

  // ── 13. DynamoDB errors → 500 ────────────────────────────────────────────

  describe('500 Internal Server Error', () => {
    it('returns 500 for unexpected DynamoDB errors', async () => {
      mockLoadProduct.mockRejectedValueOnce(new Error('connection lost'));

      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);

      expect(result.statusCode).toBe(500);
      expect(JSON.parse(result.body).code).toBe('INTERNAL_ERROR');
    });

    it('does not expose internal error details in the 500 body', async () => {
      mockLoadProduct.mockRejectedValueOnce(new Error('secret DB internals'));

      const result = await handler(makeEvent({ productId: 'cafe_mediano' }), mockContext);
      const body = JSON.stringify(JSON.parse(result.body));

      expect(body).not.toContain('secret DB internals');
    });
  });
});
