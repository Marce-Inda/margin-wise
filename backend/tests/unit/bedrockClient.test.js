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
  validateInterpretQueryResponse,
  validateExplainResultResponse,
  parseJSONResponse,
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
  // validateInterpretQueryResponse Tests
  // ============================================================================

  describe('validateInterpretQueryResponse', () => {
    it('should accept valid interpret query response with all fields', () => {
      const response = {
        intent: 'simulate_discount',
        extractedParameters: {
          productId: 'cafe_mediano',
          discountPercent: 20,
          promotionType: 'percentage_discount'
        },
        confidence: 0.95,
        clarificationNeeded: false,
        clarificationPrompts: []
      };

      const result = validateInterpretQueryResponse(response);
      expect(result).toEqual(response);
    });

    it('should accept response with null optional parameters', () => {
      const response = {
        intent: 'unknown',
        extractedParameters: {
          productId: null,
          discountPercent: null,
          promotionType: null
        },
        confidence: 0.3,
        clarificationNeeded: true,
        clarificationPrompts: ['Which product?']
      };

      const result = validateInterpretQueryResponse(response);
      expect(result).toEqual(response);
    });

    it('should reject invalid intent', () => {
      const response = {
        intent: 'invalid_intent',
        extractedParameters: {},
        confidence: 0.9,
        clarificationNeeded: false,
        clarificationPrompts: []
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('intent must be one of');
    });

    it('should reject confidence outside 0-1 range', () => {
      const response = {
        intent: 'simulate_discount',
        extractedParameters: {},
        confidence: 1.5,
        clarificationNeeded: false,
        clarificationPrompts: []
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('confidence must be a number between 0 and 1');
    });

    it('should reject non-boolean clarificationNeeded', () => {
      const response = {
        intent: 'simulate_discount',
        extractedParameters: {},
        confidence: 0.9,
        clarificationNeeded: 'true',
        clarificationPrompts: []
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('clarificationNeeded must be a boolean');
    });

    it('should reject discountPercent outside 0-100 range', () => {
      const response = {
        intent: 'simulate_discount',
        extractedParameters: { discountPercent: 150 },
        confidence: 0.9,
        clarificationNeeded: false,
        clarificationPrompts: []
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('discountPercent must be a number between 0 and 100');
    });

    it('should reject invalid promotionType', () => {
      const response = {
        intent: 'simulate_promotion',
        extractedParameters: { promotionType: 'invalid_promo' },
        confidence: 0.9,
        clarificationNeeded: false,
        clarificationPrompts: []
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('promotionType must be one of');
    });

    it('should reject missing extractedParameters', () => {
      const response = {
        intent: 'simulate_discount',
        confidence: 0.9,
        clarificationNeeded: false,
        clarificationPrompts: []
      };

      expect(() => validateInterpretQueryResponse(response)).toThrow('extractedParameters must be an object');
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
        extractedParameters: {
          productId: 'cafe_mediano',
          discountPercent: 20,
          promotionType: 'percentage_discount'
        },
        confidence: 0.95,
        clarificationNeeded: false,
        clarificationPrompts: []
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
      expect(result.extractedParameters.productId).toBe('cafe_mediano');
      expect(result.extractedParameters.discountPercent).toBe(20);
      expect(result.confidence).toBe(0.95);
      expect(result.clarificationNeeded).toBe(false);
    });

    it('should handle ambiguous query with clarification prompts', async () => {
      const responseData = {
        intent: 'unknown',
        extractedParameters: {},
        confidence: 0.3,
        clarificationNeeded: true,
        clarificationPrompts: ['Which product?', 'What type of promotion?']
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

      expect(result.intent).toBe('unknown');
      expect(result.clarificationNeeded).toBe(true);
      expect(result.clarificationPrompts).toHaveLength(2);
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
        extractedParameters: { productId: 'cafe_mediano', discountPercent: 20 },
        confidence: 0.9,
        clarificationNeeded: false,
        clarificationPrompts: []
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

    it('should validate response schema', async () => {
      // Response with invalid confidence
      const responseData = {
        intent: 'simulate_discount',
        extractedParameters: {},
        confidence: 1.5,
        clarificationNeeded: false,
        clarificationPrompts: []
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
        intent: 'simulate_promotion',
        extractedParameters: {
          productId: 'cafe_mediano',
          promotionType: '2x1'
        },
        confidence: 0.92,
        clarificationNeeded: false,
        clarificationPrompts: []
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

      expect(result.extractedParameters.promotionType).toBe('2x1');
    });

    it('should interpret target margin query', async () => {
      const responseData = {
        intent: 'simulate_target_margin',
        extractedParameters: {
          productId: 'cafe_mediano',
          targetMarginPercent: 50
        },
        confidence: 0.88,
        clarificationNeeded: false,
        clarificationPrompts: []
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

      expect(result.intent).toBe('simulate_target_margin');
      expect(result.extractedParameters.targetMarginPercent).toBe(50);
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
        extractedParameters: {
          productId: 'cafe_mediano',
          discountPercent: 20,
          promotionType: 'percentage_discount'
        },
        confidence: 0.95,
        clarificationNeeded: false,
        clarificationPrompts: []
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
        { intent: 'simulate_discount', params: { discountPercent: 20 } },
        { intent: 'simulate_promotion', params: { promotionType: '2x1' } },
        { intent: 'simulate_target_margin', params: { targetMarginPercent: 50 } }
      ];

      queries.forEach(q => {
        const data = {
          intent: q.intent,
          extractedParameters: { productId: 'cafe_mediano', ...q.params },
          confidence: 0.9,
          clarificationNeeded: false,
          clarificationPrompts: []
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
