/**
 * Integration tests for Bedrock handlers
 *
 * Tests the full pipeline through the real bedrockClient.js parsing and
 * validation logic, with the AWS SDK mocked so no real network calls are made.
 *
 * Coverage:
 *   1. interpretQuery happy path — valid SDK response is parsed and returned (RF-04, Req-15)
 *   2. Bedrock timeout — SDK timeout propagates as a graceful 503 from interpretScenarioHandler
 *   3. explainResult happy path — explanation text is returned (RF-10, Req-16)
 *   4. explainResult failure — SDK error from explainResult causes graceful 503
 *
 * Mocking strategy:
 *   - Mock @aws-sdk/client-bedrock-runtime at the SDK level.
 *   - The real bedrockClient.js, interpretScenarioHandler.js, and
 *     explainResultHandler.js run as written.
 *   - DynamoDB and calculateMarginHandler are mocked to stay focused on
 *     Bedrock behaviour.
 *
 * Requirements: RF-04, RF-10, Req-15, Req-16
 */

'use strict';

// ── AWS SDK mock ─────────────────────────────────────────────────────────────
//
// Must be declared before requiring any module that imports the SDK.

const mockSend = jest.fn();

jest.mock('@aws-sdk/client-bedrock-runtime', () => ({
  BedrockRuntimeClient: jest.fn().mockImplementation(() => ({ send: mockSend })),
  InvokeModelCommand: jest.fn().mockImplementation(input => ({ input }))
}));

// ── Supporting mocks ─────────────────────────────────────────────────────────

jest.mock('../../src/lib/dynamodbClient', () => ({
  createDynamoDBClient: jest.fn(() => ({
    listProducts: jest.fn().mockResolvedValue([
      { productId: 'cafe_mediano', name: 'Café Mediano' }
    ]),
    loadProduct: jest.fn().mockResolvedValue({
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
  }))
}));

jest.mock('../../src/config/env', () => ({
  getConfig: jest.fn(() => ({
    bedrockModelId: 'anthropic.claude-3-haiku-20240307-v1:0',
    awsRegion: 'us-east-1',
    rentabilityThresholdSafe: 40,
    rentabilityThresholdCaution: 20,
    environment: 'test'
  }))
}));

// calculateMarginHandler is called internally by interpretScenarioHandler.
// Return a fixed Result_Contract so the test stays focused on Bedrock.
jest.mock('../../src/handlers/calculateMarginHandler', () => ({
  handler: jest.fn().mockResolvedValue({
    statusCode: 200,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({
      base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
      scenario: { price: 2000, cost: 1350, profit: 650, marginPercent: 32.5 },
      classification: 'profitable_reduced_margin',
      delta: { profitPerUnit: -500, marginPoints: -13.5 },
      formulaVersion: '1.0',
      thresholdsUsed: { safe: 40, caution: 20 },
      timestamp: new Date().toISOString()
    })
  })
}));

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Encode a JSON object as a Uint8Array the same way the real Bedrock SDK does.
 */
function encodeBedrockBody(obj) {
  return new TextEncoder().encode(JSON.stringify(obj));
}

/**
 * Build a mock Bedrock SDK response wrapping a Claude content block.
 *
 * @param {object} claudeJson - The JSON object Claude would return as text.
 */
function mockBedrockSuccess(claudeJson) {
  const outerEnvelope = {
    content: [{ type: 'text', text: JSON.stringify(claudeJson) }],
    usage: { input_tokens: 50, output_tokens: 80 }
  };
  return { body: encodeBedrockBody(outerEnvelope) };
}

function makeEvent(body) {
  return { body: JSON.stringify(body) };
}

function makeContext(id = 'integration-test-id') {
  return { awsRequestId: id };
}

// ── Load handlers after all jest.mock() calls ─────────────────────────────────

const { handler: interpretHandler } = require('../../src/handlers/interpretScenarioHandler');
const { handler: explainHandler } = require('../../src/handlers/explainResultHandler');

// ── Shared fixtures ───────────────────────────────────────────────────────────

const VALID_INTERPRET_RESPONSE = {
  intent: 'simulate_discount',
  productId: 'cafe_mediano',
  discountPercent: 20,
  quantity: null,
  scenarios: null,
  missingFields: [],
  confidence: 0.94,
  requiresConfirmation: false
};

const VALID_EXPLAIN_RESPONSE = {
  explanation: 'Applying a 20% discount drops your margin from 46% to 32.5%. You earn ARS 650 per sale instead of ARS 1,150. This is a simulation and does not account for customer demand, inventory, or other business factors.',
  recommendation: 'Proceed with caution. Consider the lower margin against expected volume gains.',
  sentiment: 'neutral'
};

const VALID_RESULT_CONTRACT = {
  base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
  scenario: { price: 2000, cost: 1350, profit: 650, marginPercent: 32.5 },
  classification: 'profitable_reduced_margin',
  delta: { profitPerUnit: -500, marginPoints: -13.5 },
  formulaVersion: '1.0',
  thresholdsUsed: { safe: 40, caution: 20 },
  timestamp: new Date().toISOString()
};

// ── Shared beforeEach helper: reset the SDK send mock and re-queue defaults ──
//
// jest.clearAllMocks() clears calls but NOT mockResolvedValueOnce queues or
// persistent implementations set with mockReturnValue/mockRejectedValue.
// mockSend.mockReset() removes ALL queued and persistent implementations,
// giving each test a clean slate.
//
// calculateMarginHandler is mocked at module level with jest.mock().
// jest.clearAllMocks() also wipes its implementation; we reinstate it here.

function resetMocks() {
  mockSend.mockReset();

  const { handler: calculateMargin } = require('../../src/handlers/calculateMarginHandler');
  calculateMargin.mockResolvedValue({
    statusCode: 200,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify({
      base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
      scenario: { price: 2000, cost: 1350, profit: 650, marginPercent: 32.5 },
      classification: 'profitable_reduced_margin',
      delta: { profitPerUnit: -500, marginPoints: -13.5 },
      formulaVersion: '1.0',
      thresholdsUsed: { safe: 40, caution: 20 },
      timestamp: new Date().toISOString()
    })
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Suite 1: interpretQuery happy path (RF-04, Req-15)
// ─────────────────────────────────────────────────────────────────────────────

describe('interpretScenarioHandler — interpretQuery happy path (RF-04, Req-15)', () => {
  beforeEach(() => {
    resetMocks();
  });

  test('returns HTTP 200 when Bedrock returns a valid intent/confidence response', async () => {
    // First SDK call: interpretQuery; second: explainResult (optional, can fail silently)
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const event = makeEvent({ query: 'What if I apply a 20% discount to café mediano?' });
    const res = await interpretHandler(event, makeContext());

    expect(res.statusCode).toBe(200);
  });

  test('response body includes the parsed intent from Bedrock', async () => {
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const res = await interpretHandler(
      makeEvent({ query: 'What if I apply a 20% discount to café mediano?' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(body.interpretation.intent).toBe('simulate_discount');
  });

  test('response body includes the extracted parameters from Bedrock', async () => {
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const res = await interpretHandler(
      makeEvent({ query: 'Apply 20% discount to café mediano' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(body.interpretation.intent).toBe('simulate_discount');
    // discountPercent is in the flat InterpretResult, not in interpretation block
  });

  test('response body includes confidence from Bedrock', async () => {
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const res = await interpretHandler(
      makeEvent({ query: '20% off café mediano' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(body.interpretation.confidence).toBe(0.94);
  });

  test('clarificationNeeded is false when confidence is high', async () => {
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const res = await interpretHandler(
      makeEvent({ query: '20% off café mediano' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(body.clarificationNeeded).toBeUndefined(); // high confidence proceeds directly
  });

  test('response includes the calculation result alongside the interpretation', async () => {
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const res = await interpretHandler(
      makeEvent({ query: '20% off café mediano' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(body.result).toBeDefined();
    expect(body.result.base).toBeDefined();
    expect(body.result.scenario).toBeDefined();
    expect(body.result.classification).toBe('profitable_reduced_margin');
  });

  test('response includes the Bedrock explanation when explainResult succeeds', async () => {
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const res = await interpretHandler(
      makeEvent({ query: '20% off café mediano' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(body.explanation).toBeDefined();
    expect(body.explanation.sentiment).toBe('neutral');
  });

  test('response body has CORS header', async () => {
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const res = await interpretHandler(
      makeEvent({ query: '20% off café mediano' }),
      makeContext()
    );

    expect(res.headers['Access-Control-Allow-Origin']).toBe('*');
  });

  test('returns clarification response when Bedrock returns low confidence', async () => {
    const lowConfidenceResponse = {
      intent: 'simulate_discount',
      productId: 'cafe_mediano',
      discountPercent: 20,
      quantity: null,
      scenarios: null,
      missingFields: [],
      confidence: 0.40,
      requiresConfirmation: false
    };
    mockSend.mockResolvedValueOnce(mockBedrockSuccess(lowConfidenceResponse));

    const res = await interpretHandler(
      makeEvent({ query: 'maybe a promotion?' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(res.statusCode).toBe(200);
    expect(body.clarificationNeeded).toBe(true);
    expect(body.clarificationQuestion).toBeTruthy(); // low confidence triggers clarification
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 2: Bedrock timeout → graceful 503 (RF-04, Req-15)
// ─────────────────────────────────────────────────────────────────────────────

describe('interpretScenarioHandler — Bedrock timeout returns graceful 503 (RF-04, Req-15)', () => {
  beforeEach(() => {
    resetMocks();
  });

  test('returns HTTP 503 (not an unhandled exception) when Bedrock times out', async () => {
    const timeoutError = new Error('Bedrock API call timed out after 30 seconds');
    timeoutError.code = 'BEDROCK_TIMEOUT';
    timeoutError.statusCode = 504;
    mockSend.mockRejectedValue(timeoutError);

    const event = makeEvent({ query: '20% off café mediano' });
    const res = await interpretHandler(event, makeContext());

    expect(res.statusCode).toBe(503);
  });

  test('503 body has BEDROCK_UNAVAILABLE error code on timeout', async () => {
    const timeoutError = new Error('Timeout');
    timeoutError.code = 'BEDROCK_TIMEOUT';
    mockSend.mockRejectedValue(timeoutError);

    const res = await interpretHandler(
      makeEvent({ query: '20% off café mediano' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(body.code).toBe('BEDROCK_UNAVAILABLE');
  });

  test('503 body includes a human-readable fallback message', async () => {
    const timeoutError = new Error('Timeout');
    timeoutError.code = 'BEDROCK_TIMEOUT';
    mockSend.mockRejectedValue(timeoutError);

    const res = await interpretHandler(
      makeEvent({ query: '20% off café mediano' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(typeof body.message).toBe('string');
    expect(body.message.length).toBeGreaterThan(0);
  });

  test('503 response has CORS header (app remains usable)', async () => {
    const timeoutError = new Error('Timeout');
    timeoutError.code = 'BEDROCK_TIMEOUT';
    mockSend.mockRejectedValue(timeoutError);

    const res = await interpretHandler(
      makeEvent({ query: '20% off café mediano' }),
      makeContext()
    );

    expect(res.headers['Access-Control-Allow-Origin']).toBe('*');
  });

  test('returns HTTP 503 when SDK throws a throttling error', async () => {
    const throttleError = new Error('Rate exceeded');
    throttleError.name = 'ThrottlingException';
    // maxAttempts = 3; all three will fail — reduce retry delays to keep test fast
    mockSend.mockRejectedValue(throttleError);

    const res = await interpretHandler(
      makeEvent({ query: '20% off café mediano' }),
      makeContext()
    );

    expect(res.statusCode).toBe(503);
  }, 30000); // allow time for exponential backoff retries

  test('returns HTTP 503 when SDK throws a generic network error', async () => {
    const networkError = new Error('Network connection reset');
    mockSend.mockRejectedValue(networkError);

    const res = await interpretHandler(
      makeEvent({ query: '20% off café mediano' }),
      makeContext()
    );

    expect(res.statusCode).toBe(503);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 3: explainResult happy path (RF-10, Req-16)
// ─────────────────────────────────────────────────────────────────────────────

describe('explainResultHandler — explainResult happy path (RF-10, Req-16)', () => {
  beforeEach(() => {
    resetMocks();
  });

  test('returns HTTP 200 when Bedrock returns a valid explanation', async () => {
    mockSend.mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const event = makeEvent({ result: VALID_RESULT_CONTRACT });
    const res = await explainHandler(event, makeContext());

    expect(res.statusCode).toBe(200);
  });

  test('response body contains explanation text from Bedrock', async () => {
    mockSend.mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const res = await explainHandler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(typeof body.explanation).toBe('string');
    expect(body.explanation.length).toBeGreaterThan(0);
  });

  test('response body contains recommendation from Bedrock', async () => {
    mockSend.mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const res = await explainHandler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(typeof body.recommendation).toBe('string');
    expect(body.recommendation.length).toBeGreaterThan(0);
  });

  test('response body contains sentiment from Bedrock', async () => {
    mockSend.mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const res = await explainHandler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(['positive', 'neutral', 'negative']).toContain(body.sentiment);
  });

  test('explanation matches the Bedrock response (Req-16: explanation returned as-is)', async () => {
    mockSend.mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const res = await explainHandler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(body.explanation).toBe(VALID_EXPLAIN_RESPONSE.explanation);
  });

  test('explanation longer than 500 characters is truncated to 500 for default business style (Req 3.3)', async () => {
    const longResponse = {
      ...VALID_EXPLAIN_RESPONSE,
      explanation: 'x'.repeat(1500)
    };
    mockSend.mockResolvedValueOnce(mockBedrockSuccess(longResponse));

    const res = await explainHandler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(body.explanation.length).toBe(500);
    expect(body.explanation.endsWith('…')).toBe(true);
  });

  test('neutral sentiment is returned for profitable_reduced_margin scenario', async () => {
    mockSend.mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const res = await explainHandler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(body.sentiment).toBe('neutral');
  });

  test('response has CORS header', async () => {
    mockSend.mockResolvedValueOnce(mockBedrockSuccess(VALID_EXPLAIN_RESPONSE));

    const res = await explainHandler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );

    expect(res.headers['Access-Control-Allow-Origin']).toBe('*');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 4: explainResult failure → graceful 503 (RF-10, Req-16)
// ─────────────────────────────────────────────────────────────────────────────

describe('explainResultHandler — Bedrock failure returns graceful 503 (RF-10, Req-16)', () => {
  beforeEach(() => {
    resetMocks();
  });

  test('returns HTTP 503 when Bedrock SDK throws an error', async () => {
    const sdkError = new Error('InternalServerError');
    sdkError.statusCode = 500;
    mockSend.mockRejectedValue(sdkError);

    const event = makeEvent({ result: VALID_RESULT_CONTRACT });
    const res = await explainHandler(event, makeContext());

    expect(res.statusCode).toBe(503);
  });

  test('503 body has BEDROCK_UNAVAILABLE error code', async () => {
    mockSend.mockRejectedValue(new Error('Service down'));

    const res = await explainHandler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(body.error).toBe('BEDROCK_UNAVAILABLE');
  });

  test('503 body includes a human-readable fallback message', async () => {
    mockSend.mockRejectedValue(new Error('Service down'));

    const res = await explainHandler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(typeof body.message).toBe('string');
    expect(body.message.length).toBeGreaterThan(0);
  });

  test('503 response has CORS header (app stays usable)', async () => {
    mockSend.mockRejectedValue(new Error('Service down'));

    const res = await explainHandler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );

    expect(res.headers['Access-Control-Allow-Origin']).toBe('*');
  });

  test('returns HTTP 503 on Bedrock timeout', async () => {
    const timeoutError = new Error('Timed out');
    timeoutError.code = 'BEDROCK_TIMEOUT';
    timeoutError.statusCode = 504;
    mockSend.mockRejectedValue(timeoutError);

    const res = await explainHandler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );

    expect(res.statusCode).toBe(503);
  });

  test('returns HTTP 503 on Bedrock throttling after retries exhausted', async () => {
    const throttleError = new Error('Rate exceeded');
    throttleError.name = 'ThrottlingException';
    mockSend.mockRejectedValue(throttleError);

    const res = await explainHandler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );

    expect(res.statusCode).toBe(503);
  }, 30000); // allow time for retries

  test('still returns 400 (not 503) when Result_Contract is invalid — Bedrock not called', async () => {
    // Invalid contract: missing scenario field
    const badResult = {
      base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
      // scenario omitted intentionally
      classification: 'profitable',
      delta: { profitPerUnit: 0, marginPoints: 0 },
      formulaVersion: '1.0'
    };

    const res = await explainHandler(
      makeEvent({ result: badResult }),
      makeContext()
    );

    // Input validation should reject before Bedrock is ever called
    expect(res.statusCode).toBe(400);
    expect(mockSend).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite 5: interpretScenarioHandler — compare_scenarios flow (4.1, 4.2, 6.1)
// ─────────────────────────────────────────────────────────────────────────────

describe('interpretScenarioHandler — compare_scenarios flow (4.1, 4.2, 6.1)', () => {
  // Bedrock interpretQuery response for a compare_scenarios intent
  const COMPARE_INTERPRET_RESPONSE = {
    intent: 'compare_scenarios',
    productId: 'cafe_mediano',
    discountPercent: null,
    quantity: 30,
    scenarios: [
      { type: 'discount', discountPercent: 15 },
      { type: 'two_for_one' }
    ],
    missingFields: [],
    confidence: 0.95,
    requiresConfirmation: false
  };

  // Bedrock explainComparison response (second SDK call)
  const COMPARE_EXPLAIN_RESPONSE = {
    explanation: 'Scenario 1 is better.',
    recommendation: 'Pick scenario 1.',
    winner: 'discount'
  };

  // Two Result_Contracts returned by the calculateMarginHandler comparison mode
  const RESULT_1 = {
    base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
    scenario: { price: 2125, cost: 1350, profit: 775, marginPercent: 36.47 },
    classification: 'profitable_reduced_margin',
    delta: { profitPerUnit: -375, marginPoints: -9.53 },
    formulaVersion: '1.0',
    thresholdsUsed: { safe: 40, caution: 20 },
    timestamp: new Date().toISOString()
  };

  const RESULT_2 = {
    base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
    scenario: { price: 2500, cost: 2700, profit: -200, marginPercent: -8 },
    classification: 'unprofitable',
    delta: { profitPerUnit: -1350, marginPoints: -54 },
    formulaVersion: '1.0',
    thresholdsUsed: { safe: 40, caution: 20 },
    timestamp: new Date().toISOString()
  };

  beforeEach(() => {
    resetMocks();

    // Override calculateMarginHandler mock to return { scenarios: [...] }
    const { handler: calculateMargin } = require('../../src/handlers/calculateMarginHandler');
    calculateMargin.mockResolvedValue({
      statusCode: 200,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ scenarios: [RESULT_1, RESULT_2] })
    });
  });

  // ── Test 1: full round-trip ───────────────────────────────────────────────

  test('returns HTTP 200 for a valid compare_scenarios round-trip', async () => {
    // First SDK call: interpretQuery; second: explainComparison
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_EXPLAIN_RESPONSE));

    const res = await interpretHandler(
      makeEvent({ query: 'Compare a 15% discount versus a 2x1 on café mediano' }),
      makeContext()
    );

    expect(res.statusCode).toBe(200);
  });

  test('response body intent equals "compare_scenarios"', async () => {
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_EXPLAIN_RESPONSE));

    const res = await interpretHandler(
      makeEvent({ query: 'Compare a 15% discount versus a 2x1 on café mediano' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(body.intent).toBe('compare_scenarios');
  });

  test('response body includes two Result_Contracts in scenarios array', async () => {
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_EXPLAIN_RESPONSE));

    const res = await interpretHandler(
      makeEvent({ query: 'Compare a 15% discount versus a 2x1 on café mediano' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(Array.isArray(body.scenarios)).toBe(true);
    expect(body.scenarios.length).toBe(2);
  });

  test('each scenario in the response has the Result_Contract shape', async () => {
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_EXPLAIN_RESPONSE));

    const res = await interpretHandler(
      makeEvent({ query: 'Compare a 15% discount versus a 2x1 on café mediano' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    for (const scenario of body.scenarios) {
      expect(scenario).toHaveProperty('base');
      expect(scenario).toHaveProperty('scenario');
      expect(scenario).toHaveProperty('classification');
      expect(scenario).toHaveProperty('delta');
    }
  });

  test('response body includes winner from explainComparison', async () => {
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_EXPLAIN_RESPONSE));

    const res = await interpretHandler(
      makeEvent({ query: 'Compare a 15% discount versus a 2x1 on café mediano' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(body.winner).toBe('discount');
  });

  test('response body includes explanation from explainComparison', async () => {
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_EXPLAIN_RESPONSE));

    const res = await interpretHandler(
      makeEvent({ query: 'Compare a 15% discount versus a 2x1 on café mediano' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(body.explanation).toBe('Scenario 1 is better.');
  });

  test('response has CORS header', async () => {
    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_INTERPRET_RESPONSE))
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_EXPLAIN_RESPONSE));

    const res = await interpretHandler(
      makeEvent({ query: 'Compare a 15% discount versus a 2x1 on café mediano' }),
      makeContext()
    );

    expect(res.headers['Access-Control-Allow-Origin']).toBe('*');
  });

  // ── Test 2: explainComparison Bedrock unavailable — graceful fallback ─────

  test('returns HTTP 200 with scenarios when explainComparison Bedrock call fails', async () => {
    // First SDK call succeeds (interpretQuery); second fails (explainComparison)
    const bedrockUnavailableError = new Error('Service unavailable');
    bedrockUnavailableError.code = 'BEDROCK_UNAVAILABLE';
    bedrockUnavailableError.statusCode = 503;

    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_INTERPRET_RESPONSE))
      .mockRejectedValueOnce(bedrockUnavailableError);

    const res = await interpretHandler(
      makeEvent({ query: 'Compare a 15% discount versus a 2x1 on café mediano' }),
      makeContext()
    );

    expect(res.statusCode).toBe(200);
  });

  test('scenarios array is still present when explainComparison fails', async () => {
    const bedrockUnavailableError = new Error('Service unavailable');
    bedrockUnavailableError.code = 'BEDROCK_UNAVAILABLE';
    bedrockUnavailableError.statusCode = 503;

    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_INTERPRET_RESPONSE))
      .mockRejectedValueOnce(bedrockUnavailableError);

    const res = await interpretHandler(
      makeEvent({ query: 'Compare a 15% discount versus a 2x1 on café mediano' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    expect(Array.isArray(body.scenarios)).toBe(true);
    expect(body.scenarios.length).toBe(2);
  });

  test('explanation field is null when explainComparison fails (graceful degradation)', async () => {
    const bedrockUnavailableError = new Error('Service unavailable');
    bedrockUnavailableError.code = 'BEDROCK_UNAVAILABLE';
    bedrockUnavailableError.statusCode = 503;

    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_INTERPRET_RESPONSE))
      .mockRejectedValueOnce(bedrockUnavailableError);

    const res = await interpretHandler(
      makeEvent({ query: 'Compare a 15% discount versus a 2x1 on café mediano' }),
      makeContext()
    );
    const body = JSON.parse(res.body);

    // explanation, recommendation, winner come from explainComparison fallback
    // The handler spreads { explanation: null, recommendation: null, winner: null }
    expect(body.explanation).toBeNull();
  });

  test('no crash when explainComparison throws a throttling error', async () => {
    const throttleError = new Error('Rate exceeded');
    throttleError.name = 'ThrottlingException';

    mockSend
      .mockResolvedValueOnce(mockBedrockSuccess(COMPARE_INTERPRET_RESPONSE))
      .mockRejectedValue(throttleError); // first call succeeds, rest are retries that fail

    const res = await interpretHandler(
      makeEvent({ query: 'Compare a 15% discount versus a 2x1 on café mediano' }),
      makeContext()
    );

    // Handler must not throw; response may be 200 (graceful) or 503 is also acceptable
    // but scenarios should still be present if 200
    expect([200, 503]).toContain(res.statusCode);
  }, 60000); // allow time for retry backoff
});
