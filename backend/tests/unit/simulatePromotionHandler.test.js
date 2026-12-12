/**
 * Tests for simulatePromotionHandler
 *
 * Tests 2x1 promotions, combo promotions, and commission changes.
 * Uses mocked DynamoDB client and classifyRentability function.
 *
 * Requirements: RF-06, RF-07, Req-6, Req-7, Req-14 AC-2
 */

const { handler } = require('../../src/handlers/simulatePromotionHandler');
const dynamodbClient = require('../../src/lib/dynamodbClient');

// Mock DynamoDB client
jest.mock('../../src/lib/dynamodbClient');

// Mock environment variables
process.env.AWS_REGION = 'us-east-1';
process.env.DYNAMODB_TABLE_NAME = 'marginwise-products-mvp';

// ── Test Data ──────────────────────────────────────────────────────────────

const mockCafeProduct = {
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

const mockMedialunaProduct = {
  productId: 'medialuna',
  name: 'Medialuna',
  price: 1200,
  costInsumos: 400,
  costEmpaque: 100,
  costOperativo: 150,
  commissionPercent: 0,
  commissionFixed: 0,
  currency: 'ARS'
};

const mockContext = {
  awsRequestId: 'test-request-id-123'
};

// ── Tests ──────────────────────────────────────────────────────────────────

describe('simulatePromotionHandler', () => {

  beforeEach(() => {
    jest.clearAllMocks();
  });

  // ── 2x1 Promotion Tests ───────────────────────────────────────────────────

  describe('2x1 Promotion', () => {

    test('should calculate 2x1 promotion for valid product', async () => {
      dynamodbClient.createDynamoDBClient.mockReturnValue({
        loadProduct: jest.fn().mockResolvedValue(mockCafeProduct)
      });

      const event = {
        body: JSON.stringify({
          promotionType: '2x1',
          productId: 'cafe_mediano'
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.error).not.toBe(true);
      expect(body.base).toBeDefined();
      expect(body.scenario).toBeDefined();
      expect(body.classification).toBeDefined();
      expect(body.additionalContext).toBeDefined();
      expect(body.additionalContext.promotionType).toBe('2x1');
      expect(body.additionalContext.transactionMetrics).toBeDefined();
      expect(body.additionalContext.transactionMetrics.unitsDelivered).toBe(2);
      expect(body.additionalContext.transactionMetrics.unitsCharged).toBe(1);
    });

    test('should return 404 when product not found', async () => {
      dynamodbClient.createDynamoDBClient.mockReturnValue({
        loadProduct: jest.fn().mockRejectedValue({
          code: 'PRODUCT_NOT_FOUND',
          message: 'Product "unknown_product" not found'
        })
      });

      const event = {
        body: JSON.stringify({
          promotionType: '2x1',
          productId: 'unknown_product'
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(404);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('PRODUCT_NOT_FOUND');
    });

    test('should return 400 when productId is missing', async () => {
      const event = {
        body: JSON.stringify({
          promotionType: '2x1'
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('VALIDATION_ERROR');
      expect(body.errors.productId).toBeDefined();
    });

    test('should return 400 when productId is not a string', async () => {
      const event = {
        body: JSON.stringify({
          promotionType: '2x1',
          productId: 123
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('VALIDATION_ERROR');
    });

    test('should return 503 on DynamoDB error', async () => {
      dynamodbClient.createDynamoDBClient.mockReturnValue({
        loadProduct: jest.fn().mockRejectedValue({
          code: 'DynamoDBError',
          message: 'Read capacity exceeded'
        })
      });

      const event = {
        body: JSON.stringify({
          promotionType: '2x1',
          productId: 'cafe_mediano'
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(503);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('SERVICE_UNAVAILABLE');
    });
  });

  // ── Combo Promotion Tests ──────────────────────────────────────────────────

  describe('Combo Promotion', () => {

    test('should calculate combo promotion with valid products', async () => {
      dynamodbClient.createDynamoDBClient.mockReturnValue({
        loadProduct: jest.fn()
          .mockResolvedValueOnce(mockCafeProduct)
          .mockResolvedValueOnce(mockMedialunaProduct)
      });

      const event = {
        body: JSON.stringify({
          promotionType: 'combo',
          productIds: ['cafe_mediano', 'medialuna'],
          quantities: [1, 2],
          comboDiscountPercent: 10
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.error).not.toBe(true);
      expect(body.base).toBeDefined();
      expect(body.scenario).toBeDefined();
      expect(body.classification).toBeDefined();
      expect(body.additionalContext).toBeDefined();
      expect(body.additionalContext.promotionType).toBe('combo');
      expect(body.additionalContext.itemized).toBeDefined();
      expect(body.additionalContext.itemized.length).toBe(2);
    });

    test('should calculate combo without discount', async () => {
      dynamodbClient.createDynamoDBClient.mockReturnValue({
        loadProduct: jest.fn()
          .mockResolvedValueOnce(mockCafeProduct)
          .mockResolvedValueOnce(mockMedialunaProduct)
      });

      const event = {
        body: JSON.stringify({
          promotionType: 'combo',
          productIds: ['cafe_mediano', 'medialuna'],
          quantities: [1, 1]
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.additionalContext.comboDiscountPercent).toBe(0);
    });

    test('should return 400 when productIds is not an array', async () => {
      const event = {
        body: JSON.stringify({
          promotionType: 'combo',
          productIds: 'cafe_mediano',
          quantities: [1]
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('VALIDATION_ERROR');
      expect(body.errors.productIds).toBeDefined();
    });

    test('should return 400 when productIds is empty', async () => {
      const event = {
        body: JSON.stringify({
          promotionType: 'combo',
          productIds: [],
          quantities: []
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('VALIDATION_ERROR');
    });

    test('should return 400 when quantities array length does not match', async () => {
      const event = {
        body: JSON.stringify({
          promotionType: 'combo',
          productIds: ['cafe_mediano', 'medialuna'],
          quantities: [1]
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.errors.quantities).toBeDefined();
    });

    test('should return 400 when quantity is not a positive integer', async () => {
      const event = {
        body: JSON.stringify({
          promotionType: 'combo',
          productIds: ['cafe_mediano', 'medialuna'],
          quantities: [1, 0]
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.errors.quantities).toBeDefined();
    });

    test('should return 400 when comboDiscountPercent is invalid', async () => {
      const event = {
        body: JSON.stringify({
          promotionType: 'combo',
          productIds: ['cafe_mediano'],
          quantities: [1],
          comboDiscountPercent: 150
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.errors.comboDiscountPercent).toBeDefined();
    });

    test('should return 404 when any product not found', async () => {
      dynamodbClient.createDynamoDBClient.mockReturnValue({
        loadProduct: jest.fn()
          .mockResolvedValueOnce(mockCafeProduct)
          .mockRejectedValueOnce({
            code: 'PRODUCT_NOT_FOUND',
            message: 'Product "unknown" not found'
          })
      });

      const event = {
        body: JSON.stringify({
          promotionType: 'combo',
          productIds: ['cafe_mediano', 'unknown'],
          quantities: [1, 1]
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(404);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('PRODUCT_NOT_FOUND');
    });
  });

  // ── Commission Change Tests ────────────────────────────────────────────────

  describe('Commission Change', () => {

    test('should calculate commission change with percent', async () => {
      dynamodbClient.createDynamoDBClient.mockReturnValue({
        loadProduct: jest.fn().mockResolvedValue(mockCafeProduct)
      });

      const event = {
        body: JSON.stringify({
          promotionType: 'commission_change',
          productId: 'cafe_mediano',
          newCommissionPercent: 5
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.error).not.toBe(true);
      expect(body.base).toBeDefined();
      expect(body.scenario).toBeDefined();
      expect(body.additionalContext).toBeDefined();
      expect(body.additionalContext.promotionType).toBe('commission_change');
      expect(body.additionalContext.commissionChange).toBeDefined();
      expect(body.additionalContext.commissionChange.newCommissionPercent).toBe(5);
    });

    test('should calculate commission change with fixed amount', async () => {
      dynamodbClient.createDynamoDBClient.mockReturnValue({
        loadProduct: jest.fn().mockResolvedValue(mockCafeProduct)
      });

      const event = {
        body: JSON.stringify({
          promotionType: 'commission_change',
          productId: 'cafe_mediano',
          newCommissionFixed: 200
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(200);
      const body = JSON.parse(result.body);
      expect(body.error).not.toBe(true);
      expect(body.additionalContext.commissionChange.newCommissionFixed).toBe(200);
    });

    test('should return 400 when no commission values provided', async () => {
      const event = {
        body: JSON.stringify({
          promotionType: 'commission_change',
          productId: 'cafe_mediano'
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.errors.commission).toBeDefined();
    });

    test('should return 400 when commission percent is invalid', async () => {
      const event = {
        body: JSON.stringify({
          promotionType: 'commission_change',
          productId: 'cafe_mediano',
          newCommissionPercent: 150
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.errors.newCommissionPercent).toBeDefined();
    });

    test('should return 400 when commission fixed is negative', async () => {
      const event = {
        body: JSON.stringify({
          promotionType: 'commission_change',
          productId: 'cafe_mediano',
          newCommissionFixed: -100
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.errors.newCommissionFixed).toBeDefined();
    });

    test('should return 404 when product not found', async () => {
      dynamodbClient.createDynamoDBClient.mockReturnValue({
        loadProduct: jest.fn().mockRejectedValue({
          code: 'PRODUCT_NOT_FOUND'
        })
      });

      const event = {
        body: JSON.stringify({
          promotionType: 'commission_change',
          productId: 'unknown',
          newCommissionPercent: 5
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(404);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
    });
  });

  // ── General Error Handling ────────────────────────────────────────────────

  describe('Error Handling', () => {

    test('should return 400 when body is missing', async () => {
      const event = {};

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('MISSING_BODY');
    });

    test('should return 400 when body is invalid JSON', async () => {
      const event = {
        body: 'invalid json {'
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('INVALID_JSON');
    });

    test('should return 400 when promotionType is missing', async () => {
      const event = {
        body: JSON.stringify({
          productId: 'cafe_mediano'
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('VALIDATION_ERROR');
    });

    test('should return 400 for unsupported promotion type', async () => {
      const event = {
        body: JSON.stringify({
          promotionType: 'unknown_type',
          productId: 'cafe_mediano'
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(400);
      const body = JSON.parse(result.body);
      expect(body.error).toBe(true);
      expect(body.code).toBe('UNSUPPORTED_PROMOTION_TYPE');
    });

    test('should handle case-insensitive promotion type', async () => {
      dynamodbClient.createDynamoDBClient.mockReturnValue({
        loadProduct: jest.fn().mockResolvedValue(mockCafeProduct)
      });

      const event = {
        body: JSON.stringify({
          promotionType: '2X1',
          productId: 'cafe_mediano'
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(200);
    });
  });

  // ── Response Format Tests ──────────────────────────────────────────────────

  describe('Response Format', () => {

    test('should include CORS headers in response', async () => {
      dynamodbClient.createDynamoDBClient.mockReturnValue({
        loadProduct: jest.fn().mockResolvedValue(mockCafeProduct)
      });

      const event = {
        body: JSON.stringify({
          promotionType: '2x1',
          productId: 'cafe_mediano'
        })
      };

      const result = await handler(event, mockContext);

      expect(result.headers['Access-Control-Allow-Origin']).toBe('*');
      expect(result.headers['Content-Type']).toBe('application/json');
    });

    test('should include request ID in context when available', async () => {
      dynamodbClient.createDynamoDBClient.mockReturnValue({
        loadProduct: jest.fn().mockResolvedValue(mockCafeProduct)
      });

      const event = {
        body: JSON.stringify({
          promotionType: '2x1',
          productId: 'cafe_mediano'
        })
      };

      const result = await handler(event, mockContext);

      expect(result.statusCode).toBe(200);
      // Request ID is used for logging, can't directly test it here
      // but we verify the handler completes successfully
    });
  });
});
