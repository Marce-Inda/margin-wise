/**
 * Unit tests for createProductHandler
 *
 * Validates: RF-01, Req-1 AC-4, Req-13 AC-3, Req-13 AC-4,
 *            Req-13 AC-6, Req-13 AC-7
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
const { handler, generateProductId } = require('../../src/handlers/createProductHandler');

// ── Fixtures ───────────────────────────────────────────────────────────────

const VALID_PRODUCT = {
  productId: 'cafe-mediano',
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

/**
 * Build a minimal Lambda proxy event with a JSON body.
 */
function makeEvent(body) {
  return {
    httpMethod: 'POST',
    body: body === undefined ? null : JSON.stringify(body)
  };
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('createProductHandler', () => {
  let mockCreateProduct;

  beforeEach(() => {
    jest.clearAllMocks();

    mockCreateProduct = jest.fn().mockResolvedValue({
      ...VALID_PRODUCT,
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z'
    });
    createDynamoDBClient.mockReturnValue({ createProduct: mockCreateProduct });
  });

  // ── 1. Happy path (Req-13 AC-3) ──────────────────────────────────────────

  describe('201 Created — successful product creation', () => {
    it('returns 201 with the created product in the body', async () => {
      const result = await handler(makeEvent(VALID_PRODUCT), mockContext);

      expect(result.statusCode).toBe(201);
      const body = JSON.parse(result.body);
      expect(body.product).toBeDefined();
      expect(body.product.productId).toBe('cafe-mediano');
    });

    it('passes the full product payload to createProduct', async () => {
      await handler(makeEvent(VALID_PRODUCT), mockContext);

      expect(mockCreateProduct).toHaveBeenCalledTimes(1);
      const arg = mockCreateProduct.mock.calls[0][0];
      expect(arg.name).toBe('Café Mediano');
      expect(arg.price).toBe(2500);
    });

    it('includes timestamps from the DB layer in the response', async () => {
      const result = await handler(makeEvent(VALID_PRODUCT), mockContext);
      const { product } = JSON.parse(result.body);

      expect(product.createdAt).toBeDefined();
      expect(product.updatedAt).toBeDefined();
    });
  });

  // ── 2. Auto-generated productId ───────────────────────────────────────────

  describe('productId generation from name', () => {
    it('generates a kebab-case productId when none is provided', async () => {
      const { productId: _, ...noId } = VALID_PRODUCT;
      await handler(makeEvent(noId), mockContext);

      const arg = mockCreateProduct.mock.calls[0][0];
      expect(arg.productId).toBe('cafe-mediano');
    });

    it('lowercases the generated id', async () => {
      const payload = { ...VALID_PRODUCT, name: 'Cortado Especial', productId: undefined };
      delete payload.productId;
      await handler(makeEvent(payload), mockContext);

      const arg = mockCreateProduct.mock.calls[0][0];
      expect(arg.productId).toMatch(/^[a-z0-9-]+$/);
    });

    it('strips accents from the generated id', async () => {
      expect(generateProductId('Café Mediano')).toBe('cafe-mediano');
      expect(generateProductId('Medialunas')).toBe('medialunas');
    });

    it('replaces spaces with hyphens', async () => {
      expect(generateProductId('Jugo de Naranja')).toBe('jugo-de-naranja');
    });

    it('handles special characters gracefully', async () => {
      expect(generateProductId('Combo 2x1 !!!!')).toBe('combo-2x1');
    });

    it('trims leading and trailing hyphens', async () => {
      expect(generateProductId('  Cortado  ')).toBe('cortado');
    });
  });

  // ── 3. Missing body (Req-13 AC-4) ─────────────────────────────────────────

  describe('400 Bad Request — missing or malformed body', () => {
    it('returns 400 when body is absent', async () => {
      const result = await handler({ httpMethod: 'POST', body: null }, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('MISSING_BODY');
    });

    it('returns 400 for malformed JSON', async () => {
      const result = await handler({ httpMethod: 'POST', body: '{bad json}' }, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.code).toBe('INVALID_JSON');
    });
  });

  // ── 4. Field-level validation errors (Req-1 AC-4, Req-13 AC-4, Req-13 AC-7) ──

  describe('400 Bad Request — field-level validation', () => {
    it('returns 400 with field errors when required fields are missing', async () => {
      const result = await handler(makeEvent({ name: 'Test' }), mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('VALIDATION_ERROR');
      expect(body.errors).toBeDefined();
    });

    it('error response includes per-field messages', async () => {
      const result = await handler(makeEvent({ name: 'Only Name' }), mockContext);
      const body = JSON.parse(result.body);

      // price, costInsumos, costEmpaque, costOperativo, currency are missing
      expect(body.errors.price).toBeDefined();
      expect(body.errors.costInsumos).toBeDefined();
      expect(body.errors.currency).toBeDefined();
    });

    it('returns 400 when price is negative', async () => {
      const result = await handler(
        makeEvent({ ...VALID_PRODUCT, price: -1 }),
        mockContext
      );

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.errors.price).toBeDefined();
    });

    it('returns 400 when commissionPercent exceeds 100', async () => {
      const result = await handler(
        makeEvent({ ...VALID_PRODUCT, commissionPercent: 150 }),
        mockContext
      );

      expect(result.statusCode).toBe(400);
    });

    it('error response includes both error code and human-readable message', async () => {
      const result = await handler(makeEvent({}), mockContext);
      const body = JSON.parse(result.body);

      // Req-13 AC-7: errors include code and message
      expect(typeof body.code).toBe('string');
      expect(typeof body.message).toBe('string');
      expect(body.code.length).toBeGreaterThan(0);
      expect(body.message.length).toBeGreaterThan(0);
    });

    it('does not call createProduct when validation fails', async () => {
      await handler(makeEvent({ name: 'Incomplete' }), mockContext);
      expect(mockCreateProduct).not.toHaveBeenCalled();
    });
  });

  // ── 5. Duplicate productId (Req-13 AC-6) ──────────────────────────────────

  describe('409 Conflict — duplicate productId', () => {
    it('returns 409 when the product already exists', async () => {
      mockCreateProduct.mockRejectedValueOnce({
        error: true,
        code: 'PRODUCT_ALREADY_EXISTS',
        message: 'Product with ID "cafe-mediano" already exists'
      });

      const result = await handler(makeEvent(VALID_PRODUCT), mockContext);

      expect(result.statusCode).toBe(409);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('PRODUCT_ALREADY_EXISTS');
    });

    it('includes a human-readable message in the 409 response', async () => {
      mockCreateProduct.mockRejectedValueOnce({
        error: true,
        code: 'PRODUCT_ALREADY_EXISTS',
        message: 'Product with ID "cafe-mediano" already exists'
      });

      const result = await handler(makeEvent(VALID_PRODUCT), mockContext);
      const body = JSON.parse(result.body);
      expect(typeof body.message).toBe('string');
      expect(body.message.length).toBeGreaterThan(0);
    });
  });

  // ── 6. Unexpected errors → 500 ────────────────────────────────────────────

  describe('500 Internal Server Error', () => {
    it('returns 500 for unhandled database errors', async () => {
      mockCreateProduct.mockRejectedValueOnce(new Error('connection lost'));

      const result = await handler(makeEvent(VALID_PRODUCT), mockContext);

      expect(result.statusCode).toBe(500);
      const body = JSON.parse(result.body);
      expect(body.code).toBe('INTERNAL_ERROR');
    });

    it('does not expose internal error details in the 500 body', async () => {
      mockCreateProduct.mockRejectedValueOnce(new Error('secret internal message'));

      const result = await handler(makeEvent(VALID_PRODUCT), mockContext);
      const body = JSON.parse(result.body);

      expect(JSON.stringify(body)).not.toContain('secret internal message');
    });
  });

  // ── 7. Response structure ──────────────────────────────────────────────────

  describe('response structure', () => {
    it('includes Content-Type: application/json header', async () => {
      const result = await handler(makeEvent(VALID_PRODUCT), mockContext);
      expect(result.headers['Content-Type']).toBe('application/json');
    });

    it('includes CORS Allow-Origin header', async () => {
      const result = await handler(makeEvent(VALID_PRODUCT), mockContext);
      expect(result.headers['Access-Control-Allow-Origin']).toBe('*');
    });

    it('body is always valid JSON', async () => {
      const result = await handler(makeEvent(VALID_PRODUCT), mockContext);
      expect(() => JSON.parse(result.body)).not.toThrow();
    });

    it('accepts body passed as a parsed object (non-string)', async () => {
      const result = await handler({ body: VALID_PRODUCT }, mockContext);
      expect(result.statusCode).toBe(201);
    });
  });
});
