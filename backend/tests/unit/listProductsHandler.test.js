/**
 * Unit tests for listProductsHandler
 *
 * Validates: RF-01, Req-13 AC-1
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
const { handler } = require('../../src/handlers/listProductsHandler');
const { DEMO_PRODUCTS } = require('../../src/config/constants');

// ── Helpers ────────────────────────────────────────────────────────────────

/**
 * Build a minimal Lambda proxy event.
 * @param {object|null} body - JSON-serialisable body, or null for no body.
 * @returns {object}
 */
function makeEvent(body = null) {
  return {
    httpMethod: 'GET',
    body: body ? JSON.stringify(body) : null
  };
}

const mockContext = { awsRequestId: 'test-request-id' };

// ── Tests ──────────────────────────────────────────────────────────────────

describe('listProductsHandler', () => {
  let mockListProducts;

  beforeEach(() => {
    jest.clearAllMocks();

    mockListProducts = jest.fn().mockResolvedValue(DEMO_PRODUCTS);
    createDynamoDBClient.mockReturnValue({ listProducts: mockListProducts });
  });

  // ── 1. Happy path ──────────────────────────────────────────────────────

  describe('successful responses', () => {
    it('returns 200 with products array and computed fields', async () => {
      const result = await handler(makeEvent(), mockContext);

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.products).toHaveLength(DEMO_PRODUCTS.length);
      expect(body.count).toBe(DEMO_PRODUCTS.length);
    });

    it('attaches computedFields to every product', async () => {
      const result = await handler(makeEvent(), mockContext);
      const { products } = JSON.parse(result.body);

      for (const product of products) {
        expect(product.computedFields).not.toBeNull();
        expect(typeof product.computedFields.costBase).toBe('number');
        expect(typeof product.computedFields.currentMarginPercent).toBe('number');
        expect(typeof product.computedFields.commissionAmountAtCurrentPrice).toBe('number');
      }
    });

    it('calculates correct margin for Café Mediano (price 2500, costs 1350)', async () => {
      const result = await handler(makeEvent(), mockContext);
      const { products } = JSON.parse(result.body);

      const cafe = products.find(p => p.productId === 'cafe_mediano');
      expect(cafe).toBeDefined();
      // costBase = 800 + 150 + 400 = 1350
      expect(cafe.computedFields.costBase).toBe(1350);
      // margin = (2500 - 1350) / 2500 × 100 = 46
      expect(cafe.computedFields.currentMarginPercent).toBe(46);
      // commissions are 0 for demo products
      expect(cafe.computedFields.commissionAmountAtCurrentPrice).toBe(0);
    });

    it('defaults filter to "all" when body is absent', async () => {
      await handler(makeEvent(), mockContext);
      expect(mockListProducts).toHaveBeenCalledWith('all');
    });

    it('passes explicit filter "demo" to dynamodbClient', async () => {
      await handler(makeEvent({ filter: 'demo' }), mockContext);
      expect(mockListProducts).toHaveBeenCalledWith('demo');
    });

    it('passes explicit filter "custom" to dynamodbClient', async () => {
      mockListProducts.mockResolvedValueOnce([]);
      await handler(makeEvent({ filter: 'custom' }), mockContext);
      expect(mockListProducts).toHaveBeenCalledWith('custom');
    });

    it('includes filter in the response body', async () => {
      const result = await handler(makeEvent({ filter: 'demo' }), mockContext);
      const body = JSON.parse(result.body);
      expect(body.filter).toBe('demo');
    });

    it('returns empty products array when database returns none', async () => {
      mockListProducts.mockResolvedValueOnce([]);
      const result = await handler(makeEvent(), mockContext);
      const body = JSON.parse(result.body);
      expect(result.statusCode).toBe(200);
      expect(body.products).toEqual([]);
      expect(body.count).toBe(0);
    });
  });

  // ── 2. Filter validation ───────────────────────────────────────────────

  describe('filter validation', () => {
    it('returns 400 for an invalid filter value', async () => {
      const result = await handler(makeEvent({ filter: 'invalid' }), mockContext);
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('INVALID_FILTER');
    });

    it('returns 400 for malformed JSON body', async () => {
      const result = await handler({ body: '{not json}' }, mockContext);
      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.code).toBe('INVALID_FILTER');
    });

    it('accepts body passed as a parsed object (non-string)', async () => {
      const result = await handler({ body: { filter: 'all' } }, mockContext);
      expect(result.statusCode).toBe(200);
    });
  });

  // ── 3. DynamoDB fallback ────────────────────────────────────────────────

  describe('DynamoDB unavailability fallback', () => {
    it('returns 200 with demo products when DynamoDB is unavailable', async () => {
      mockListProducts.mockRejectedValueOnce({
        error: true,
        code: 'DYNAMODB_UNAVAILABLE',
        message: 'Database request timed out'
      });

      const result = await handler(makeEvent(), mockContext);

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.fallback).toBe(true);
      expect(body.products.length).toBeGreaterThan(0);
    });

    it('sets fallback: true flag in the response', async () => {
      mockListProducts.mockRejectedValueOnce({
        error: true,
        code: 'DYNAMODB_UNAVAILABLE',
        message: 'Timeout'
      });

      const result = await handler(makeEvent(), mockContext);
      const body = JSON.parse(result.body);
      expect(body.fallback).toBe(true);
      expect(typeof body.fallbackReason).toBe('string');
    });

    it('also falls back for DYNAMODB_ERROR code', async () => {
      mockListProducts.mockRejectedValueOnce({
        error: true,
        code: 'DYNAMODB_ERROR',
        message: 'Unknown DB error'
      });

      const result = await handler(makeEvent(), mockContext);
      expect(result.statusCode).toBe(200);
      expect(JSON.parse(result.body).fallback).toBe(true);
    });

    it('returns empty products in fallback when filter is "custom"', async () => {
      mockListProducts.mockRejectedValueOnce({
        error: true,
        code: 'DYNAMODB_UNAVAILABLE',
        message: 'Timeout'
      });

      const result = await handler(makeEvent({ filter: 'custom' }), mockContext);
      const body = JSON.parse(result.body);
      expect(result.statusCode).toBe(200);
      expect(body.products).toEqual([]);
      expect(body.fallback).toBe(true);
    });

    it('returns demo products in fallback for filter "demo"', async () => {
      mockListProducts.mockRejectedValueOnce({
        error: true,
        code: 'DYNAMODB_UNAVAILABLE',
        message: 'Timeout'
      });

      const result = await handler(makeEvent({ filter: 'demo' }), mockContext);
      const body = JSON.parse(result.body);
      expect(body.products.length).toBe(DEMO_PRODUCTS.length);
    });

    it('attaches computedFields in fallback mode', async () => {
      mockListProducts.mockRejectedValueOnce({
        error: true,
        code: 'DYNAMODB_UNAVAILABLE',
        message: 'Timeout'
      });

      const result = await handler(makeEvent(), mockContext);
      const { products } = JSON.parse(result.body);
      for (const p of products) {
        expect(p.computedFields).not.toBeNull();
      }
    });
  });

  // ── 4. Unexpected errors → 500 ─────────────────────────────────────────

  describe('unexpected errors', () => {
    it('returns 500 for unhandled errors', async () => {
      mockListProducts.mockRejectedValueOnce(new Error('Something completely unexpected'));

      const result = await handler(makeEvent(), mockContext);

      expect(result.statusCode).toBe(500);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('INTERNAL_ERROR');
    });

    it('does not expose internal error details in the 500 response', async () => {
      mockListProducts.mockRejectedValueOnce(new Error('internal aws arn secret stuff'));

      const result = await handler(makeEvent(), mockContext);
      const body = JSON.parse(result.body);

      expect(JSON.stringify(body)).not.toContain('internal aws arn secret stuff');
    });
  });

  // ── 5. Response structure ──────────────────────────────────────────────

  describe('response structure', () => {
    it('always includes Content-Type: application/json header', async () => {
      const result = await handler(makeEvent(), mockContext);
      expect(result.headers['Content-Type']).toBe('application/json');
    });

    it('always includes CORS Allow-Origin header', async () => {
      const result = await handler(makeEvent(), mockContext);
      expect(result.headers['Access-Control-Allow-Origin']).toBe('*');
    });

    it('body is valid JSON in all cases', async () => {
      const result = await handler(makeEvent(), mockContext);
      expect(() => JSON.parse(result.body)).not.toThrow();
    });
  });
});
