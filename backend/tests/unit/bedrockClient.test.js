/**
 * Unit tests for bedrockClient.js
 * 
 * Tests Bedrock integration including:
 * - Query interpretation with schema validation
 * - Result explanation generation
 * - Retry logic with exponential backoff
 * - Timeout handling
 * - Error scenarios
 * 
 * Requirements: RF-04, RF-10, Req-11, Req-15, Req-16
 */

const {
  initializeBedrockClient,
  callBedrock,
  interpretQuery,
  explainResult,
  explainComparison,
  validateInterpretQueryResponse,
  validateExplainResultResponse,
  validateComparisonResponse,
  parseJSONResponse,
  sanitiseQuery,
  logPerformanceMetric,
  ALLOWED_INTENTS,
  ALLOWED_PROMOTION_TYPES,
  CONFIDENCE_THRESHOLD,
  RETRY_CONFIG
} = require('../../src/lib/bedrockClient');

// Mock the Bedrock client
jest.mock('@aws-sdk/client-bedrock-runtime', () => ({
  BedrockRuntimeClient: jest.fn(),
  InvokeModelCommand: jest.fn()
}));

describe('bedrockClient', () => {
  let mockClient;
  let mockConfig;

  beforeEach(() => {
    mockClient = {
      send: jest.fn()
    };
    
    mockConfig = {
      bedrockModelId: 'anthropic.claude-3-haiku-20240307-v1:0',
      awsRegion: 'us-east-1',
      environment: 'test'
    };

    jest.clearAllMocks();
  });

  // ============================================================================
  // validateInterpretQueryResponse Tests (v2 flat schema)
  // ============================================================================

  describe('validateInterpretQueryResponse', () => {
    it('should accept a valid v2 response with all required fields', () => {
      const response = {
        intent: 'simulate_discount',
        productId: 'cafe_mediano',
        discountPercent: 20,
        quantity: null,
        scenarios: null,
        missingFields: [],
        confidence: 0.95,
        requiresConfirmation: false
      };

      const result = validateInterpretQueryResponse(response);
      expect(result).toEqual(response);
    });

    // Task 2.2 — explicit test with all new fields populated (non-null quantity)
    // Validates: Requirements 1.2
    it('should accept a valid v2 response with all new fields populated', () => {
      const response = {
        intent: 'simulate_discount',
        productId: 'cafe_mediano',
        discountPercent: 20,
        quantity: 30,
        scenarios: null,
        missingFields: [],
        confidence: 0.94,
        requiresConfirmation: false
      };

      const result = validateInterpretQueryResponse(response);
      expect(result).toEqual(response);
    });

    it('should accept response with null optional fields', () => {
      const response = {
        intent: 'simulate_two_for_one',
        productId: null,
        discountPercent: null,
        quantity: null,
        scenarios: null,
        missingFields: ['productId'],
        confidence: 0.65,
        requiresConfirmation: false
      };

      const result = validateInterpretQueryResponse(response);
      expect(result).toEqual(response);
    });

    it('should accept response with non-null quantity', () => {
      const response = {
        intent: 'calculate_volume',
        productId: 'cortado',
        discountPercent: null,
        quantity: 10,
        scenarios: null,
        missingFields: [],
        confidence: 0.91,
        requiresConfirmation: false
      };

      const result = validateInterpretQueryResponse(response);
      expect(result).toEqual(response);
    });

    it('should accept response with scenarios array', () => {
      const response = {
        intent: 'compare_scenarios',
        productId: 'cafe_mediano',
        discountPercent: null,
        quantity: null,
        scenarios: [{ discountPercent: 10 }, { discountPercent: 20 }],
        missingFields: [],
        confidence: 0.94,
        requiresConfirmation: false
      };

      const result = validateInterpretQueryResponse(response);
      expect(result).toEqual(response);
    });

    it('should reject invalid intent', () => {
      const response = {
        intent: 'invalid_intent',
        productId: null,
        discountPercent: null,
        quantity: null,
        scenarios: null,
        missingFields: [],
        confidence: 0.9,
        requiresConfirmation: false
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('intent must be one of');
    });

    it('should reject confidence outside 0-1 range', () => {
      const response = {
        intent: 'simulate_discount',
        productId: null,
        discountPercent: null,
        quantity: null,
        scenarios: null,
        missingFields: [],
        confidence: 1.5,
        requiresConfirmation: false
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('confidence must be a number between 0 and 1');
    });

    it('should reject non-boolean requiresConfirmation', () => {
      const response = {
        intent: 'simulate_discount',
        productId: null,
        discountPercent: null,
        quantity: null,
        scenarios: null,
        missingFields: [],
        confidence: 0.85,
        requiresConfirmation: 'true'
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('requiresConfirmation must be a boolean');
    });

    it('should reject missing missingFields', () => {
      const response = {
        intent: 'simulate_discount',
        productId: null,
        discountPercent: null,
        quantity: null,
        scenarios: null,
        confidence: 0.9,
        requiresConfirmation: false
        // missingFields absent
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('missingFields must be an array');
    });

    it('should reject missingFields that is not an array', () => {
      const response = {
        intent: 'simulate_discount',
        productId: null,
        discountPercent: null,
        quantity: null,
        scenarios: null,
        missingFields: 'productId',
        confidence: 0.9,
        requiresConfirmation: false
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('missingFields must be an array');
    });

    it('should reject missingFields containing non-string items', () => {
      const response = {
        intent: 'simulate_discount',
        productId: null,
        discountPercent: null,
        quantity: null,
        scenarios: null,
        missingFields: [42],
        confidence: 0.9,
        requiresConfirmation: false
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('missingFields must contain only strings');
    });

    it('should reject discountPercent outside 0-100', () => {
      const response = {
        intent: 'simulate_discount',
        productId: 'cafe_mediano',
        discountPercent: 150,
        quantity: null,
        scenarios: null,
        missingFields: [],
        confidence: 0.9,
        requiresConfirmation: false
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('discountPercent must be a number between 0 and 100');
    });

    it('should reject non-integer quantity', () => {
      const response = {
        intent: 'calculate_volume',
        productId: 'cortado',
        discountPercent: null,
        quantity: 1.5,
        scenarios: null,
        missingFields: [],
        confidence: 0.9,
        requiresConfirmation: false
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('quantity must be a positive integer or null');
    });

    it('should reject quantity of zero', () => {
      const response = {
        intent: 'calculate_volume',
        productId: 'cortado',
        discountPercent: null,
        quantity: 0,
        scenarios: null,
        missingFields: [],
        confidence: 0.9,
        requiresConfirmation: false
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('quantity must be a positive integer or null');
    });

    it('should reject scenarios that is not an array', () => {
      const response = {
        intent: 'compare_scenarios',
        productId: 'cafe_mediano',
        discountPercent: null,
        quantity: null,
        scenarios: { discountPercent: 10 },
        missingFields: [],
        confidence: 0.9,
        requiresConfirmation: false
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('scenarios must be an array or null');
    });

    it('should reject unexpected top-level properties', () => {
      const response = {
        intent: 'simulate_discount',
        productId: 'cafe_mediano',
        discountPercent: 20,
        quantity: null,
        scenarios: null,
        missingFields: [],
        confidence: 0.95,
        requiresConfirmation: false,
        unexpectedField: 'should not be here'
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('unexpected top-level properties');
    });

    it('should reject the old extractedParameters key as an unexpected property', () => {
      const response = {
        intent: 'simulate_discount',
        productId: 'cafe_mediano',
        discountPercent: 20,
        quantity: null,
        scenarios: null,
        missingFields: [],
        confidence: 0.95,
        requiresConfirmation: false,
        extractedParameters: { promotionType: 'percentage_discount' }
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('unexpected top-level properties');
    });

    it('should reject the old clarificationNeeded key as an unexpected property', () => {
      const response = {
        intent: 'simulate_discount',
        productId: null,
        discountPercent: null,
        quantity: null,
        scenarios: null,
        missingFields: [],
        confidence: 0.9,
        requiresConfirmation: false,
        clarificationNeeded: false
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('unexpected top-level properties');
    });
  });

  // ============================================================================
  // validateExplainResultResponse Tests
  // ============================================================================

  describe('validateExplainResultResponse', () => {
    it('should accept valid explain result response', () => {
      const response = {
        explanation: 'This discount reduces your margin from 46% to 32.5%.',
        recommendation: 'This scenario is viable if volume increases.',
        sentiment: 'neutral'
      };

      const result = validateExplainResultResponse(response);
      expect(result).toEqual(response);
    });

    it('should reject empty explanation', () => {
      const response = {
        explanation: '',
        recommendation: 'This is good',
        sentiment: 'positive'
      };

      expect(() => validateExplainResultResponse(response)).toThrow('explanation must be a non-empty string');
    });

    it('should reject invalid sentiment', () => {
      const response = {
        explanation: 'Some explanation',
        recommendation: 'Some recommendation',
        sentiment: 'very_positive'
      };

      expect(() => validateExplainResultResponse(response)).toThrow('sentiment must be one of');
    });

    it('should accept all valid sentiment values', () => {
      ['positive', 'neutral', 'negative'].forEach(sentiment => {
        const response = {
          explanation: 'Some explanation',
          recommendation: 'Some recommendation',
          sentiment
        };

        const result = validateExplainResultResponse(response);
        expect(result.sentiment).toBe(sentiment);
      });
    });
  });

  // ============================================================================
  // parseJSONResponse Tests
  // ============================================================================

  describe('parseJSONResponse', () => {
    it('should parse valid JSON', () => {
      const json = '{"key": "value", "number": 42}';
      const result = parseJSONResponse(json);
      expect(result).toEqual({ key: 'value', number: 42 });
    });

    it('should extract JSON from text with other content', () => {
      const text = 'Here is the JSON: {"intent": "simulate_discount"} - end of response';
      const result = parseJSONResponse(text);
      expect(result).toEqual({ intent: 'simulate_discount' });
    });

    it('should throw error for invalid JSON', () => {
      const text = 'This is not {valid JSON';
      expect(() => parseJSONResponse(text)).toThrow('Failed to parse Bedrock response as JSON');
    });

    it('should throw error when no JSON found', () => {
      const text = 'This is plain text with no JSON';
      expect(() => parseJSONResponse(text)).toThrow('No JSON found in response');
    });
  });

  // ============================================================================
  // callBedrock Tests
  // ============================================================================

  describe('callBedrock', () => {
    it('should successfully call Bedrock and return response text', async () => {
      const responseText = '{"status": "ok"}';
      const mockResponse = {
        body: JSON.stringify({
          content: [{ text: responseText }],
          usage: { output_tokens: 10 }
        })
      };

      mockClient.send.mockResolvedValueOnce(mockResponse);

      const result = await callBedrock(
        mockClient,
        'anthropic.claude-3-haiku-20240307-v1:0',
        'System prompt',
        'User message',
        'request-123',
        mockConfig
      );

      expect(result).toBe(responseText);
      expect(mockClient.send).toHaveBeenCalledTimes(1);
    });

    it('should retry on throttling error', async () => {
      const throttleError = new Error('Throttling');
      throttleError.name = 'ThrottlingException';

      const responseText = '{"status": "ok"}';
      const mockResponse = {
        body: JSON.stringify({
          content: [{ text: responseText }],
          usage: { output_tokens: 10 }
        })
      };

      mockClient.send
        .mockRejectedValueOnce(throttleError)
        .mockRejectedValueOnce(throttleError)
        .mockResolvedValueOnce(mockResponse);

      const result = await callBedrock(
        mockClient,
        'anthropic.claude-3-haiku-20240307-v1:0',
        'System prompt',
        'User message',
        'request-123',
        mockConfig
      );

      expect(result).toBe(responseText);
      expect(mockClient.send).toHaveBeenCalledTimes(3);
    }, 15000);

    it('should throw BEDROCK_MODEL_NOT_FOUND on 404', async () => {
      const notFoundError = new Error('Not found');
      notFoundError.statusCode = 404;
      notFoundError.name = 'ResourceNotFound';

      mockClient.send.mockRejectedValueOnce(notFoundError);

      await expect(
        callBedrock(
          mockClient,
          'anthropic.claude-3-haiku-20240307-v1:0',
          'System prompt',
          'User message',
          'request-123',
          mockConfig
        )
      ).rejects.toThrow('not found or not accessible');
    });

    it('should respect retry count limit', async () => {
      const error = new Error('Throttled');
      error.name = 'ThrottlingException';

      mockClient.send.mockRejectedValue(error);

      await expect(
        callBedrock(
          mockClient,
          'anthropic.claude-3-haiku-20240307-v1:0',
          'System prompt',
          'User message',
          'request-123',
          mockConfig
        )
      ).rejects.toThrow();

      expect(mockClient.send).toHaveBeenCalledTimes(RETRY_CONFIG.maxAttempts);
    }, 15000);

    it('should throw BEDROCK_TIMEOUT on timeout', async () => {
      // Create a mock that times out
      mockClient.send.mockImplementationOnce(() => 
        new Promise((resolve, reject) => {
          setTimeout(() => reject(new Error('Timeout')), 100);
        })
      );

      await expect(
        callBedrock(
          mockClient,
          'anthropic.claude-3-haiku-20240307-v1:0',
          'System prompt',
          'User message',
          'request-123',
          mockConfig
        )
      ).rejects.toThrow();
    }, 35000); // Increase timeout for this test
  });

  // ============================================================================
  // interpretQuery Tests
  // ============================================================================

  describe('interpretQuery', () => {
    it('should successfully interpret a discount query', async () => {
      const responseData = {
        intent: 'simulate_discount',
        productId: 'cafe_mediano',
        discountPercent: 20,
        quantity: null,
        scenarios: null,
        missingFields: [],
        confidence: 0.95,
        requiresConfirmation: false
      };

      mockClient.send.mockResolvedValueOnce({
        body: JSON.stringify({
          content: [{ text: JSON.stringify(responseData) }],
          usage: { output_tokens: 10 }
        })
      });

      const result = await interpretQuery(mockClient, 'What if I apply a 20% discount to the medium coffee?', {
        requestId: 'req-123',
        config: mockConfig
      });

      expect(result.intent).toBe('simulate_discount');
      expect(result.productId).toBe('cafe_mediano');
      expect(result.discountPercent).toBe(20);
      expect(result.confidence).toBe(0.95);
      expect(result.requiresConfirmation).toBe(false);
    });

    it('should handle ambiguous query with missingFields', async () => {
      const responseData = {
        intent: 'simulate_discount',
        productId: null,
        discountPercent: null,
        quantity: null,
        scenarios: null,
        missingFields: ['productId', 'discountPercent'],
        confidence: 0.25,
        requiresConfirmation: false
      };

      mockClient.send.mockResolvedValueOnce({
        body: JSON.stringify({
          content: [{ text: JSON.stringify(responseData) }],
          usage: { output_tokens: 10 }
        })
      });

      const result = await interpretQuery(mockClient, 'What about a promotion?', {
        requestId: 'req-123',
        config: mockConfig
      });

      expect(result.intent).toBe('simulate_discount');
      expect(result.missingFields).toHaveLength(2);
      expect(result.requiresConfirmation).toBe(false);
    });

    it('should throw error for empty query', async () => {
      await expect(
        interpretQuery(mockClient, '', {
          requestId: 'req-123',
          config: mockConfig
        })
      ).rejects.toThrow('Query must be a non-empty string');
    });

    it('should throw error when client is not provided', async () => {
      await expect(
        interpretQuery(null, 'Some query', {
          requestId: 'req-123',
          config: mockConfig
        })
      ).rejects.toThrow('Bedrock client is required');
    });

    it('should include context in messages when provided', async () => {
      const responseData = {
        intent: 'simulate_discount',
        productId: 'cafe_mediano',
        discountPercent: 20,
        quantity: null,
        scenarios: null,
        missingFields: [],
        confidence: 0.9,
        requiresConfirmation: false
      };

      mockClient.send.mockResolvedValueOnce({
        body: JSON.stringify({
          content: [{ text: JSON.stringify(responseData) }],
          usage: { output_tokens: 10 }
        })
      });

      await interpretQuery(mockClient, 'What about 20% off?', {
        context: 'User selected cafe_mediano',
        requestId: 'req-123',
        config: mockConfig
      });

      expect(mockClient.send).toHaveBeenCalled();
    });

    it('should validate response schema and reject invalid confidence', async () => {
      // Response with invalid confidence
      const responseData = {
        intent: 'simulate_discount',
        productId: null,
        discountPercent: null,
        quantity: null,
        scenarios: null,
        missingFields: [],
        confidence: 1.5,
        requiresConfirmation: false
      };

      mockClient.send.mockResolvedValueOnce({
        body: JSON.stringify({
          content: [{ text: JSON.stringify(responseData) }],
          usage: { output_tokens: 10 }
        })
      });

      await expect(
        interpretQuery(mockClient, 'Some query', {
          requestId: 'req-123',
          config: mockConfig
        })
      ).rejects.toThrow('confidence must be a number between 0 and 1');
    });

    it('should interpret 2x1 promotion', async () => {
      const responseData = {
        intent: 'simulate_two_for_one',
        productId: 'cafe_mediano',
        discountPercent: null,
        quantity: null,
        scenarios: null,
        missingFields: [],
        confidence: 0.92,
        requiresConfirmation: false
      };

      mockClient.send.mockResolvedValueOnce({
        body: JSON.stringify({
          content: [{ text: JSON.stringify(responseData) }],
          usage: { output_tokens: 10 }
        })
      });

      const result = await interpretQuery(mockClient, 'What about a 2 for 1 on the coffee?', {
        requestId: 'req-123',
        config: mockConfig
      });

      expect(result.intent).toBe('simulate_two_for_one');
    });

    it('should interpret target price query', async () => {
      const responseData = {
        intent: 'calculate_target_price',
        productId: 'cafe_mediano',
        discountPercent: null,
        quantity: null,
        scenarios: null,
        missingFields: [],
        confidence: 0.93,
        requiresConfirmation: false
      };

      mockClient.send.mockResolvedValueOnce({
        body: JSON.stringify({
          content: [{ text: JSON.stringify(responseData) }],
          usage: { output_tokens: 10 }
        })
      });

      const result = await interpretQuery(mockClient, 'What price would give me 50% margin on medium coffee?', {
        requestId: 'req-123',
        config: mockConfig
      });

      expect(result.intent).toBe('calculate_target_price');
    });
  });

  // ============================================================================
  // explainResult Tests
  // ============================================================================

  describe('explainResult', () => {
    const mockResult = {
      base: {
        price: 2500,
        cost: 1350,
        profit: 1150,
        marginPercent: 46
      },
      scenario: {
        price: 2000,
        cost: 1350,
        profit: 650,
        marginPercent: 32.5
      },
      classification: 'profitable_reduced_margin',
      delta: {
        profitPerUnit: -500,
        marginPoints: -13.5
      }
    };

    it('should successfully explain a result', async () => {
      const responseData = {
        explanation: 'This 20% discount reduces your margin from 46% to 32.5%.',
        recommendation: 'This scenario is viable if volume increases.',
        sentiment: 'neutral'
      };

      mockClient.send.mockResolvedValueOnce({
        body: JSON.stringify({
          content: [{ text: JSON.stringify(responseData) }],
          usage: { output_tokens: 10 }
        })
      });

      const result = await explainResult(mockClient, mockResult, {
        requestId: 'req-123',
        config: mockConfig
      });

      expect(result.explanation).toContain('reduces');
      expect(result.sentiment).toBe('neutral');
    });

    it('should use casual tone when specified', async () => {
      const responseData = {
        explanation: 'Hey, this discount drops your margin to 32.5%!',
        recommendation: 'Could work if you sell more.',
        sentiment: 'neutral'
      };

      mockClient.send.mockResolvedValueOnce({
        body: JSON.stringify({
          content: [{ text: JSON.stringify(responseData) }],
          usage: { output_tokens: 10 }
        })
      });

      await explainResult(mockClient, mockResult, {
        tone: 'casual',
        requestId: 'req-123',
        config: mockConfig
      });

      expect(mockClient.send).toHaveBeenCalled();
    });

    it('should throw error for missing result fields', async () => {
      const incompleteResult = {
        base: { marginPercent: 46 }
        // missing scenario and classification
      };

      await expect(
        explainResult(mockClient, incompleteResult, {
          requestId: 'req-123',
          config: mockConfig
        })
      ).rejects.toThrow('must include base, scenario, and classification fields');
    });

    it('should throw error when client is not provided', async () => {
      await expect(
        explainResult(null, mockResult, {
          requestId: 'req-123',
          config: mockConfig
        })
      ).rejects.toThrow('Bedrock client is required');
    });

    it('should validate response schema', async () => {
      const responseData = {
        explanation: 'Some explanation',
        recommendation: 'Some recommendation',
        sentiment: 'invalid_sentiment'
      };

      mockClient.send.mockResolvedValueOnce({
        body: JSON.stringify({
          content: [{ text: JSON.stringify(responseData) }],
          usage: { output_tokens: 10 }
        })
      });

      await expect(
        explainResult(mockClient, mockResult, {
          requestId: 'req-123',
          config: mockConfig
        })
      ).rejects.toThrow('sentiment must be one of');
    });

    it('should use professional tone by default', async () => {
      const responseData = {
        explanation: 'This discount reduces profitability.',
        recommendation: 'Monitor margin closely.',
        sentiment: 'negative'
      };

      mockClient.send.mockResolvedValueOnce({
        body: JSON.stringify({
          content: [{ text: JSON.stringify(responseData) }],
          usage: { output_tokens: 10 }
        })
      });

      const result = await explainResult(mockClient, mockResult, {
        requestId: 'req-123',
        config: mockConfig
      });

      expect(result).toBeDefined();
    });

    it('should indicate negative sentiment for unprofitable scenarios', async () => {
      const unprofitableResult = {
        base: { marginPercent: 46 },
        scenario: { marginPercent: 15 },
        classification: 'unprofitable',
        delta: { marginPoints: -31 }
      };

      const responseData = {
        explanation: 'This scenario is unprofitable.',
        recommendation: 'Do not proceed with this price.',
        sentiment: 'negative'
      };

      mockClient.send.mockResolvedValueOnce({
        body: JSON.stringify({
          content: [{ text: JSON.stringify(responseData) }],
          usage: { output_tokens: 10 }
        })
      });

      const result = await explainResult(mockClient, unprofitableResult, {
        requestId: 'req-123',
        config: mockConfig
      });

      expect(result.sentiment).toBe('negative');
    });
  });

  // ============================================================================
  // Integration Tests
  // ============================================================================

  describe('Integration scenarios', () => {
    it('should handle full workflow: interpret query -> explain result', async () => {
      // First, interpret the query
      const interpretData = {
        intent: 'simulate_discount',
        productId: 'cafe_mediano',
        discountPercent: 20,
        quantity: null,
        scenarios: null,
        missingFields: [],
        confidence: 0.95,
        requiresConfirmation: false
      };

      // Then, explain the result
      const explainData = {
        explanation: 'This 20% discount reduces your margin.',
        recommendation: 'Monitor sales volume.',
        sentiment: 'neutral'
      };

      mockClient.send
        .mockResolvedValueOnce({
          body: JSON.stringify({
            content: [{ text: JSON.stringify(interpretData) }],
            usage: { output_tokens: 10 }
          })
        })
        .mockResolvedValueOnce({
          body: JSON.stringify({
            content: [{ text: JSON.stringify(explainData) }],
            usage: { output_tokens: 10 }
          })
        });

      const interpretation = await interpretQuery(
        mockClient,
        'What if I apply a 20% discount?',
        { requestId: 'req-123', config: mockConfig }
      );

      expect(interpretation.intent).toBe('simulate_discount');

      const result = {
        base: { marginPercent: 46 },
        scenario: { marginPercent: 32.5 },
        classification: 'profitable_reduced_margin',
        delta: { marginPoints: -13.5 }
      };

      const explanation = await explainResult(mockClient, result, {
        requestId: 'req-123',
        config: mockConfig
      });

      expect(explanation.sentiment).toBe('neutral');
      expect(mockClient.send).toHaveBeenCalledTimes(2);
    });

    it('should handle multiple queries with different intents', async () => {
      const queries = [
        { intent: 'simulate_discount', extra: { discountPercent: 20 } },
        { intent: 'simulate_two_for_one', extra: { discountPercent: null } },
        { intent: 'calculate_target_price', extra: { discountPercent: null } }
      ];

      queries.forEach(q => {
        const data = {
          intent: q.intent,
          productId: 'cafe_mediano',
          discountPercent: q.extra.discountPercent,
          quantity: null,
          scenarios: null,
          missingFields: [],
          confidence: 0.9,
          requiresConfirmation: false
        };

        mockClient.send.mockResolvedValueOnce({
          body: JSON.stringify({
            content: [{ text: JSON.stringify(data) }],
            usage: { output_tokens: 10 }
          })
        });
      });

      for (const query of queries) {
        const result = await interpretQuery(mockClient, 'Some query', {
          requestId: 'req-123',
          config: mockConfig
        });

        expect(result.intent).toBe(query.intent);
      }

      expect(mockClient.send).toHaveBeenCalledTimes(queries.length);
    });
  });

  // ============================================================================
  // explainComparison Tests
  // ============================================================================

  describe('explainComparison', () => {
    // Two minimal Result_Contracts used across tests
    const scenarioA = {
      base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
      scenario: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
      classification: 'profitable',
      delta: { profitPerUnit: 0, marginPoints: 0 }
    };

    const scenarioB = {
      base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
      scenario: { price: 2000, cost: 1350, profit: 650, marginPercent: 32.5 },
      classification: 'profitable_reduced_margin',
      delta: { profitPerUnit: -500, marginPoints: -13.5 }
    };

    it('should call Bedrock and return validated comparison for a valid array of Result_Contracts', async () => {
      // Requirements: 4.2, 6.1
      const responseData = {
        explanation: 'Scenario A has a higher margin of 46% vs 32.5%.',
        recommendation: 'Choose scenario A for better profitability.',
        winner: 'simple_discount'
      };

      mockClient.send.mockResolvedValueOnce({
        body: JSON.stringify({
          content: [{ text: JSON.stringify(responseData) }],
          usage: { output_tokens: 15 }
        })
      });

      const result = await explainComparison(mockClient, [scenarioA, scenarioB], {
        requestId: 'req-compare-1',
        config: mockConfig
      });

      expect(result.explanation).toBe(responseData.explanation);
      expect(result.recommendation).toBe(responseData.recommendation);
      expect(result.winner).toBe('simple_discount');
      expect(mockClient.send).toHaveBeenCalledTimes(1);
    });

    it('should return null winner when scenarios are tied', async () => {
      // Requirements: 4.2, 6.1
      const responseData = {
        explanation: 'Both scenarios yield the same margin.',
        recommendation: 'Either option is equally viable.',
        winner: null
      };

      mockClient.send.mockResolvedValueOnce({
        body: JSON.stringify({
          content: [{ text: JSON.stringify(responseData) }],
          usage: { output_tokens: 12 }
        })
      });

      const result = await explainComparison(mockClient, [scenarioA, scenarioA], {
        requestId: 'req-compare-tie',
        config: mockConfig
      });

      expect(result.winner).toBeNull();
    });

    it('should throw INVALID_INPUT without calling Bedrock when array has only 1 scenario', async () => {
      // Requirements: 4.2
      await expect(
        explainComparison(mockClient, [scenarioA], {
          requestId: 'req-compare-single',
          config: mockConfig
        })
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

      expect(mockClient.send).not.toHaveBeenCalled();
    });

    it('should throw INVALID_INPUT without calling Bedrock for empty array', async () => {
      await expect(
        explainComparison(mockClient, [], {
          requestId: 'req-compare-empty',
          config: mockConfig
        })
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

      expect(mockClient.send).not.toHaveBeenCalled();
    });

    it('should throw INVALID_INPUT when client is not provided', async () => {
      await expect(
        explainComparison(null, [scenarioA, scenarioB], {
          requestId: 'req-compare-noclient',
          config: mockConfig
        })
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    });

    it('should return a graceful error (no unhandled rejection) on Bedrock timeout', async () => {
      // Requirements: 4.2, 6.1
      const timeoutError = new Error('Bedrock API call timed out after 30 seconds');
      timeoutError.code = 'BEDROCK_TIMEOUT';
      timeoutError.statusCode = 504;

      mockClient.send.mockRejectedValueOnce(timeoutError);

      const rejection = await explainComparison(mockClient, [scenarioA, scenarioB], {
        requestId: 'req-compare-timeout',
        config: mockConfig
      }).catch(err => err);

      expect(rejection).toBeInstanceOf(Error);
      expect(rejection.code).toBe('BEDROCK_TIMEOUT');
    });

    it('should throw INVALID_RESPONSE_SCHEMA when winner field is missing', async () => {
      // Requirements: 4.2, 6.1
      const responseData = {
        explanation: 'Some comparison explanation.',
        recommendation: 'Some recommendation.'
        // winner intentionally absent
      };

      mockClient.send.mockResolvedValueOnce({
        body: JSON.stringify({
          content: [{ text: JSON.stringify(responseData) }],
          usage: { output_tokens: 10 }
        })
      });

      await expect(
        explainComparison(mockClient, [scenarioA, scenarioB], {
          requestId: 'req-compare-nowinner',
          config: mockConfig
        })
      ).rejects.toMatchObject({ code: 'INVALID_RESPONSE_SCHEMA' });
    });
  });

  // ============================================================================
  // logPerformanceMetric Tests
  // ============================================================================

  describe('logPerformanceMetric fields', () => {
    // Validates: Requirements 6.3, 8.1

    let consoleSpy;

    beforeEach(() => {
      consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(() => {
      consoleSpy.mockRestore();
    });

    it('should include fallbackUsed (false by default) in log entry', () => {
      logPerformanceMetric(
        { requestId: 'test', latencyMs: 100, attempt: 1, status: 'success' },
        {}
      );

      const logCall = consoleSpy.mock.calls[0][0];
      const parsed = JSON.parse(logCall);

      expect(Object.prototype.hasOwnProperty.call(parsed, 'fallbackUsed')).toBe(true);
      expect(parsed.fallbackUsed).toBe(false);
    });

    it('should include promptVersion (non-empty string) in log entry', () => {
      logPerformanceMetric(
        { requestId: 'test', latencyMs: 100, attempt: 1, status: 'success' },
        {}
      );

      const logCall = consoleSpy.mock.calls[0][0];
      const parsed = JSON.parse(logCall);

      expect(Object.prototype.hasOwnProperty.call(parsed, 'promptVersion')).toBe(true);
      expect(typeof parsed.promptVersion).toBe('string');
      expect(parsed.promptVersion.length).toBeGreaterThan(0);
    });

    it('should not contain price, cost, margin, or productId keys in log entry', () => {
      logPerformanceMetric(
        { requestId: 'test', latencyMs: 100, attempt: 1, status: 'success' },
        {}
      );

      const logCall = consoleSpy.mock.calls[0][0];
      const parsed = JSON.parse(logCall);

      expect(Object.prototype.hasOwnProperty.call(parsed, 'price')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(parsed, 'cost')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(parsed, 'margin')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(parsed, 'productId')).toBe(false);
    });
  });

  // ============================================================================
  // sanitiseQuery Tests
  // ============================================================================

  describe('sanitiseQuery', () => {
    // Validates: Requirements 6.2

    it('should pass a query of exactly 500 characters', () => {
      const query = 'a'.repeat(500);
      expect(sanitiseQuery(query)).toBe(query);
    });

    it('should throw QUERY_TOO_LONG for a query of 501 characters', () => {
      const query = 'a'.repeat(501);
      expect(() => sanitiseQuery(query)).toThrow('Query exceeds maximum length of 500 characters');
      try {
        sanitiseQuery(query);
      } catch (err) {
        expect(err.code).toBe('QUERY_TOO_LONG');
        expect(err.statusCode).toBe(400);
      }
    });

    it('should strip ASCII 0x00 (null character) from query', () => {
      const query = 'hello\x00world';
      expect(sanitiseQuery(query)).toBe('helloworld');
    });

    it('should strip ASCII 0x1F (unit separator) from query', () => {
      const query = 'hello\x1Fworld';
      expect(sanitiseQuery(query)).toBe('helloworld');
    });
  });

  // ============================================================================
  // Error Handling Tests
  // ============================================================================

  describe('Error handling and edge cases', () => {
    it('should handle ArrayBuffer response body', async () => {
      const responseText = '{"status": "ok"}';
      const arrayBuffer = new TextEncoder().encode(responseText);

      mockClient.send.mockResolvedValueOnce({
        body: arrayBuffer
      });

      const result = await callBedrock(
        mockClient,
        'anthropic.claude-3-haiku-20240307-v1:0',
        'System prompt',
        'User message',
        'request-123',
        mockConfig
      );

      expect(result).toBe(responseText);
    });

    it('should handle Bedrock service unavailable error', async () => {
      const error = new Error('Service unavailable');
      error.statusCode = 503;

      mockClient.send.mockRejectedValue(error);

      await expect(
        callBedrock(
          mockClient,
          'anthropic.claude-3-haiku-20240307-v1:0',
          'System prompt',
          'User message',
          'request-123',
          mockConfig
        )
      ).rejects.toThrow();
    });

    it('should handle JSON parsing error gracefully', async () => {
      mockClient.send.mockResolvedValueOnce({
        body: Buffer.from('Not valid JSON at all')
      });

      await expect(
        interpretQuery(mockClient, 'What about a discount?', {
          requestId: 'req-123',
          config: mockConfig
        })
      ).rejects.toThrow('Failed to parse Bedrock response as JSON');
    });

    it('should handle response with partial JSON data', async () => {
      const responseText = 'Here is the response: {"intent": "simulate_discount", "confidence": 0.9}';

      mockClient.send.mockResolvedValueOnce({
        body: Buffer.from(responseText)
      });

      // This should extract the JSON successfully
      const result = parseJSONResponse(responseText);
      expect(result.intent).toBe('simulate_discount');
    });
  });
});
