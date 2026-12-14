/**
 * Unit tests for interpretScenarioHandler
 *
 * Validates: RF-04, Req-4, Req-15
 */

'use strict';

// ── Mocks ──────────────────────────────────────────────────────────────────

jest.mock('../../src/lib/bedrockClient');
jest.mock('../../src/lib/dynamodbClient');
jest.mock('../../src/handlers/calculateMarginHandler');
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

const bedrockClient = require('../../src/lib/bedrockClient');
const { createDynamoDBClient } = require('../../src/lib/dynamodbClient');
const { handler: calculateMargin } = require('../../src/handlers/calculateMarginHandler');
const { handler, parseBody, validateExtractedParameters, buildCalculateMarginBody } = require('../../src/handlers/interpretScenarioHandler');

// ── Fixtures ───────────────────────────────────────────────────────────────

const MOCK_CONFIG = {};

const BASE_RESULT = {
  base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
  scenario: { price: 2000, cost: 1350, profit: 650, marginPercent: 32.5 },
  classification: 'profitable_reduced_margin',
  delta: { profitPerUnit: -500, marginPoints: -13.5 },
  formulaVersion: '1.0'
};

const MOCK_INTERPRETATION = {
  intent: 'simulate_discount',
  extractedParameters: { productId: 'cafe_mediano', discountPercent: 20 },
  confidence: 0.94,
  clarificationNeeded: false,
  clarificationPrompts: []
};

const MOCK_EXPLANATION = {
  explanation: 'Applying a 20% discount reduces your margin by 13.5 percentage points.',
  recommendation: 'Proceed with caution.',
  sentiment: 'neutral'
};

const MOCK_PRODUCTS = [
  { productId: 'cafe_mediano', name: 'Café Mediano' },
  { productId: 'medialuna', name: 'Medialuna' }
];

function makeEvent(body) {
  return { body: typeof body === 'string' ? body : JSON.stringify(body) };
}

function makeContext(id = 'test-request-id') {
  return { awsRequestId: id };
}

// ── parseBody ──────────────────────────────────────────────────────────────

describe('parseBody', () => {
  test('returns error when body is missing', () => {
    expect(parseBody({})).toMatchObject({ error: expect.any(String), code: 'MISSING_BODY' });
  });

  test('returns error when body is not valid JSON', () => {
    expect(parseBody({ body: 'not-json' })).toMatchObject({ code: 'INVALID_JSON' });
  });

  test('returns error when query is missing', () => {
    expect(parseBody({ body: JSON.stringify({}) })).toMatchObject({ code: 'MISSING_QUERY' });
  });

  test('returns error when query is empty string', () => {
    expect(parseBody({ body: JSON.stringify({ query: '   ' }) })).toMatchObject({ code: 'MISSING_QUERY' });
  });

  test('returns trimmed query and context on success', () => {
    const result = parseBody({ body: JSON.stringify({ query: '  hello  ', context: 'ctx' }) });
    expect(result).toEqual({ query: 'hello', context: 'ctx', previousScenario: null });
  });

  test('defaults context to empty string when absent', () => {
    const result = parseBody({ body: JSON.stringify({ query: 'hello' }) });
    expect(result.context).toBe('');
  });
});

// ── validateExtractedParameters ────────────────────────────────────────────

describe('validateExtractedParameters', () => {
  test('valid when all parameters are in range', () => {
    expect(validateExtractedParameters({ discountPercent: 20, commissionPercent: 5, targetMarginPercent: 40 })).toEqual({ valid: true, errors: [] });
  });

  test('invalid discountPercent below 0', () => {
    const r = validateExtractedParameters({ discountPercent: -1 });
    expect(r.valid).toBe(false);
    expect(r.errors.length).toBeGreaterThan(0);
  });

  test('invalid discountPercent above 100', () => {
    const r = validateExtractedParameters({ discountPercent: 101 });
    expect(r.valid).toBe(false);
  });

  test('invalid commissionPercent above 100', () => {
    const r = validateExtractedParameters({ commissionPercent: 150 });
    expect(r.valid).toBe(false);
  });

  test('invalid targetMarginPercent as non-number', () => {
    const r = validateExtractedParameters({ targetMarginPercent: 'high' });
    expect(r.valid).toBe(false);
  });

  test('valid when no constrained parameters are present', () => {
    expect(validateExtractedParameters({ productId: 'x' })).toEqual({ valid: true, errors: [] });
  });
});

// ── buildCalculateMarginBody ───────────────────────────────────────────────

describe('buildCalculateMarginBody', () => {
  test('maps simulate_discount to simple_discount', () => {
    const body = buildCalculateMarginBody({
      intent: 'simulate_discount',
      extractedParameters: { productId: 'cafe_mediano', discountPercent: 15 }
    });
    expect(body.promotionType).toBe('simple_discount');
    expect(body.discountPercent).toBe(15);
    expect(body.productId).toBe('cafe_mediano');
  });

  test('maps simulate_promotion_2x1 to 2x1', () => {
    const body = buildCalculateMarginBody({
      intent: 'simulate_promotion_2x1',
      extractedParameters: { productId: 'medialuna' }
    });
    expect(body.promotionType).toBe('2x1');
  });

  test('maps find_target_price to target_margin', () => {
    const body = buildCalculateMarginBody({
      intent: 'find_target_price',
      extractedParameters: { productId: 'cortado', targetMarginPercent: 50 }
    });
    expect(body.promotionType).toBe('target_margin');
    expect(body.targetMarginPercent).toBe(50);
  });

  test('maps simulate_commission_change with no promotionType', () => {
    const body = buildCalculateMarginBody({
      intent: 'simulate_commission_change',
      extractedParameters: { productId: 'cafe_mediano', commissionPercent: 10 }
    });
    expect(body.promotionType).toBeUndefined();
    expect(body.commissionPercent).toBe(10);
  });
});

// ── out_of_scope and help terminal intents ────────────────────────────────

describe('handler — out_of_scope and help terminal intents', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    bedrockClient.initializeBedrockClient.mockReturnValue(MOCK_CONFIG);
    bedrockClient.explainResult.mockResolvedValue(MOCK_EXPLANATION);
    calculateMargin.mockResolvedValue({
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(BASE_RESULT)
    });
    createDynamoDBClient.mockReturnValue({
      listProducts: jest.fn().mockResolvedValue(MOCK_PRODUCTS)
    });
  });

  test('out_of_scope: returns 200 with intent and non-empty message', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({
      intent: 'out_of_scope',
      productId: null,
      discountPercent: null,
      quantity: null,
      scenarios: null,
      missingFields: [],
      confidence: 0.95,
      requiresConfirmation: false
    });

    const res = await handler(makeEvent({ query: 'What is my tax rate?' }), makeContext());

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.intent).toBe('out_of_scope');
    expect(typeof body.message).toBe('string');
    expect(body.message.length).toBeGreaterThan(0);
  });

  test('out_of_scope: response has no result, base, or scenario fields', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({
      intent: 'out_of_scope',
      productId: null,
      discountPercent: null,
      quantity: null,
      scenarios: null,
      missingFields: [],
      confidence: 0.95,
      requiresConfirmation: false
    });

    const res = await handler(makeEvent({ query: 'Predict my sales next month' }), makeContext());
    const body = JSON.parse(res.body);

    expect(body.result).toBeUndefined();
    expect(body.base).toBeUndefined();
    expect(body.scenario).toBeUndefined();
  });

  test('out_of_scope: does not invoke calculateMargin or explainResult', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({
      intent: 'out_of_scope',
      productId: null,
      discountPercent: null,
      quantity: null,
      scenarios: null,
      missingFields: [],
      confidence: 0.95,
      requiresConfirmation: false
    });

    await handler(makeEvent({ query: 'Give me tax advice' }), makeContext());

    expect(calculateMargin).not.toHaveBeenCalled();
    expect(bedrockClient.explainResult).not.toHaveBeenCalled();
  });

  test('help: returns 200 with intent and non-empty message', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({
      intent: 'help',
      productId: null,
      discountPercent: null,
      quantity: null,
      scenarios: null,
      missingFields: [],
      confidence: 0.95,
      requiresConfirmation: false
    });

    const res = await handler(makeEvent({ query: 'What can you do?' }), makeContext());

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.intent).toBe('help');
    expect(typeof body.message).toBe('string');
    expect(body.message.length).toBeGreaterThan(0);
  });

  test('help: response has no result, base, or scenario fields', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({
      intent: 'help',
      productId: null,
      discountPercent: null,
      quantity: null,
      scenarios: null,
      missingFields: [],
      confidence: 0.95,
      requiresConfirmation: false
    });

    const res = await handler(makeEvent({ query: 'Help me' }), makeContext());
    const body = JSON.parse(res.body);

    expect(body.result).toBeUndefined();
    expect(body.base).toBeUndefined();
    expect(body.scenario).toBeUndefined();
  });

  test('help: does not invoke calculateMargin or explainResult', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({
      intent: 'help',
      productId: null,
      discountPercent: null,
      quantity: null,
      scenarios: null,
      missingFields: [],
      confidence: 0.95,
      requiresConfirmation: false
    });

    await handler(makeEvent({ query: 'How does this work?' }), makeContext());

    expect(calculateMargin).not.toHaveBeenCalled();
    expect(bedrockClient.explainResult).not.toHaveBeenCalled();
  });
});

// ── handler ────────────────────────────────────────────────────────────────

describe('handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    // Default: bedrockClient initializes successfully
    bedrockClient.initializeBedrockClient.mockReturnValue(MOCK_CONFIG);

    // Default: interpretQuery returns a confident, valid interpretation
    bedrockClient.interpretQuery.mockResolvedValue(MOCK_INTERPRETATION);

    // Default: explainResult returns an explanation
    bedrockClient.explainResult.mockResolvedValue(MOCK_EXPLANATION);

    // Default: calculateMargin returns a valid result
    calculateMargin.mockResolvedValue({
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(BASE_RESULT)
    });

    // Default: DynamoDB list returns demo products
    createDynamoDBClient.mockReturnValue({
      listProducts: jest.fn().mockResolvedValue(MOCK_PRODUCTS)
    });
  });

  // ── 400 validations ──────────────────────────────────────────────────────

  test('returns 400 when body is missing', async () => {
    const res = await handler({}, makeContext());
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).code).toBe('MISSING_BODY');
  });

  test('returns 400 when query is empty', async () => {
    const res = await handler(makeEvent({ query: '' }), makeContext());
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).code).toBe('MISSING_QUERY');
  });

  // ── 503 when Bedrock fails ───────────────────────────────────────────────

  test('returns 503 when initializeBedrockClient throws', async () => {
    bedrockClient.initializeBedrockClient.mockImplementation(() => {
      throw new Error('Init failed');
    });

    const res = await handler(makeEvent({ query: 'discount 20%' }), makeContext());
    expect(res.statusCode).toBe(503);
    expect(JSON.parse(res.body).code).toBe('BEDROCK_UNAVAILABLE');
  });

  test('returns 503 when interpretQuery throws a service error', async () => {
    const err = new Error('Throttled');
    err.code = 'THROTTLED';
    err.statusCode = 503;
    bedrockClient.interpretQuery.mockRejectedValue(err);

    const res = await handler(makeEvent({ query: 'discount 20%' }), makeContext());
    expect(res.statusCode).toBe(503);
    expect(JSON.parse(res.body).code).toBe('BEDROCK_UNAVAILABLE');
  });

  test('returns 503 when interpretQuery throws any error', async () => {
    bedrockClient.interpretQuery.mockRejectedValue(new Error('Unexpected'));

    const res = await handler(makeEvent({ query: 'discount 20%' }), makeContext());
    expect(res.statusCode).toBe(503);
  });

  // ── Clarification needed ─────────────────────────────────────────────────

  test('returns clarification response when confidence is below threshold', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({
      ...MOCK_INTERPRETATION,
      confidence: 0.70,
      clarificationNeeded: false
    });

    const res = await handler(makeEvent({ query: 'maybe discount?' }), makeContext());
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.clarificationNeeded).toBe(true);
    expect(typeof body.clarificationQuestion).toBe('string');
  });

  test('returns clarification when clarificationNeeded is true in Bedrock response', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({
      ...MOCK_INTERPRETATION,
      confidence: 0.95,
      clarificationNeeded: true
    });

    const res = await handler(makeEvent({ query: 'do something' }), makeContext());
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.interpretation.clarificationNeeded).toBe(true);
  });

  test('returns clarification when intent is not in allowed list', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({
      ...MOCK_INTERPRETATION,
      intent: 'unknown_intent',
      confidence: 0.95,
      clarificationNeeded: false
    });

    const res = await handler(makeEvent({ query: 'do something strange' }), makeContext());
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.interpretation.clarificationNeeded).toBe(true);
  });

  test('falls back to demo products when DynamoDB fails during clarification', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({
      ...MOCK_INTERPRETATION,
      extractedParameters: { productId: 'unknown_product', discountPercent: 20 },
      confidence: 0.95,
      clarificationNeeded: false
    });
    createDynamoDBClient.mockReturnValue({
      listProducts: jest.fn().mockRejectedValue(new Error('DB down'))
    });

    const res = await handler(makeEvent({ query: 'maybe?' }), makeContext());
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    // Should still return available products (demo fallback)
    expect(body.availableProducts).toBeInstanceOf(Array);
    expect(body.availableProducts.length).toBeGreaterThan(0);
  });

  // ── Parameter validation ─────────────────────────────────────────────────

  test('returns 400 when extracted discountPercent is out of range', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({
      ...MOCK_INTERPRETATION,
      extractedParameters: { productId: 'cafe_mediano', discountPercent: 150 }
    });

    const res = await handler(makeEvent({ query: 'huge discount' }), makeContext());
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).code).toBe('INVALID_EXTRACTED_PARAMETERS');
  });

  // ── Successful flow ──────────────────────────────────────────────────────

  test('returns 200 with interpretation, result, and explanation on success', async () => {
    const res = await handler(
      makeEvent({ query: 'What if I apply a 20% discount to café mediano?', context: '' }),
      makeContext()
    );

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.interpretation.intent).toBe('simulate_discount');
    expect(body.interpretation.clarificationNeeded).toBe(false);
    expect(body.result).toEqual(BASE_RESULT);
    expect(body.explanation).toEqual(MOCK_EXPLANATION);
  });

  test('returns 200 without explanation when explainResult fails', async () => {
    bedrockClient.explainResult.mockRejectedValue(new Error('Explain failed'));

    const res = await handler(makeEvent({ query: 'discount 20%' }), makeContext());
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.result).toEqual(BASE_RESULT);
    expect(body.explanation).toBeUndefined();
  });

  test('propagates non-200 responses from calculateMargin', async () => {
    calculateMargin.mockResolvedValue({
      statusCode: 404,
      headers: {},
      body: JSON.stringify({ error: true, code: 'PRODUCT_NOT_FOUND', message: 'Not found' })
    });

    const res = await handler(makeEvent({ query: 'discount 20%' }), makeContext());
    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body).code).toBe('PRODUCT_NOT_FOUND');
  });

  test('passes context string to interpretQuery', async () => {
    await handler(
      makeEvent({ query: 'same discount', context: 'last product was medialuna' }),
      makeContext()
    );

    expect(bedrockClient.interpretQuery).toHaveBeenCalledWith(
      expect.anything(),
      'same discount',
      expect.objectContaining({ context: 'last product was medialuna' })
    );
  });
});

// ── Task 5.3 — Confidence routing tests ───────────────────────────────────
// Validates: Requirements 2.1, 2.2, 2.3, 2.4

describe('handler — confidence routing', () => {
  // v2 flat interpretation with the product already in catalog (cafe_mediano)
  const V2_BASE = {
    intent: 'simulate_discount',
    productId: 'cafe_mediano',
    discountPercent: 20,
    quantity: null,
    scenarios: null,
    missingFields: [],
    confidence: 0.95,
    requiresConfirmation: false
  };

  beforeEach(() => {
    jest.clearAllMocks();
    bedrockClient.initializeBedrockClient.mockReturnValue(MOCK_CONFIG);
    bedrockClient.explainResult.mockResolvedValue(MOCK_EXPLANATION);
    calculateMargin.mockResolvedValue({
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(BASE_RESULT)
    });
    createDynamoDBClient.mockReturnValue({
      listProducts: jest.fn().mockResolvedValue(MOCK_PRODUCTS)
    });
  });

  // 2.1 — High confidence proceeds to calculation
  test('confidence 0.95 with no missing fields returns a result (triggers calculation)', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({ ...V2_BASE, confidence: 0.95 });

    const res = await handler(makeEvent({ query: '20% discount on café mediano?' }), makeContext());

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    // A result field means the financial engine was invoked
    expect(body.result).toBeDefined();
    expect(body.clarificationNeeded).toBeUndefined();
    expect(body.requiresConfirmation).toBeUndefined();
    expect(calculateMargin).toHaveBeenCalledTimes(1);
  });

  // 2.2 — Mid-band confidence asks for user confirmation without running engine
  test('confidence 0.85 returns requiresConfirmation: true without calling calculateMargin', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({ ...V2_BASE, confidence: 0.85 });

    const res = await handler(makeEvent({ query: '20% discount?' }), makeContext());

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.requiresConfirmation).toBe(true);
    expect(body.confirmationQuestion).toBeDefined();
    expect(calculateMargin).not.toHaveBeenCalled();
  });

  // 2.3 — Low confidence asks for clarification without running engine
  test('confidence 0.70 returns clarification question without calling calculateMargin', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({ ...V2_BASE, confidence: 0.70 });

    const res = await handler(makeEvent({ query: 'maybe a discount?' }), makeContext());

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.clarificationNeeded).toBe(true);
    expect(typeof body.clarificationQuestion).toBe('string');
    expect(body.clarificationQuestion.length).toBeGreaterThan(0);
    expect(calculateMargin).not.toHaveBeenCalled();
  });

  // 2.4 — missingFields overrides high confidence and forces clarification
  test('confidence 0.95 but missingFields: ["productId"] returns clarification, not calculation', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({
      ...V2_BASE,
      confidence: 0.95,
      productId: null,
      missingFields: ['productId']
    });

    const res = await handler(makeEvent({ query: '20% discount?' }), makeContext());

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.clarificationNeeded).toBe(true);
    expect(typeof body.clarificationQuestion).toBe('string');
    expect(calculateMargin).not.toHaveBeenCalled();
  });
});

// ── Task 5.4 — previousScenario context tests ─────────────────────────────
// Validates: Requirements 2.5

describe('handler — previousScenario context forwarding', () => {
  const PREVIOUS_SCENARIO = {
    base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
    scenario: { price: 2250, cost: 1350, profit: 900, marginPercent: 40 },
    classification: 'profitable',
    delta: { profitPerUnit: -250, marginPoints: -6 },
    formulaVersion: '1.0'
  };

  // Different results for 10% vs 30% discount
  const RESULT_10 = {
    base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
    scenario: { price: 2250, cost: 1350, profit: 900, marginPercent: 40 },
    classification: 'profitable',
    delta: { profitPerUnit: -250, marginPoints: -6 },
    formulaVersion: '1.0'
  };

  const RESULT_30 = {
    base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
    scenario: { price: 1750, cost: 1350, profit: 400, marginPercent: 22.86 },
    classification: 'profitable_reduced_margin',
    delta: { profitPerUnit: -750, marginPoints: -23.14 },
    formulaVersion: '1.0'
  };

  const V2_HIGH_CONFIDENCE = (discountPercent) => ({
    intent: 'simulate_discount',
    productId: 'cafe_mediano',
    discountPercent,
    quantity: null,
    scenarios: null,
    missingFields: [],
    confidence: 0.95,
    requiresConfirmation: false
  });

  beforeEach(() => {
    jest.clearAllMocks();
    bedrockClient.initializeBedrockClient.mockReturnValue(MOCK_CONFIG);
    bedrockClient.explainResult.mockResolvedValue(MOCK_EXPLANATION);
    createDynamoDBClient.mockReturnValue({
      listProducts: jest.fn().mockResolvedValue(MOCK_PRODUCTS)
    });
  });

  // 2.5 — previousScenario is forwarded to interpretQuery
  test('previousScenario is forwarded to interpretQuery in the options object', async () => {
    bedrockClient.interpretQuery.mockResolvedValue(V2_HIGH_CONFIDENCE(20));
    calculateMargin.mockResolvedValue({
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(RESULT_10)
    });

    await handler(
      makeEvent({ query: 'now try 20%', previousScenario: PREVIOUS_SCENARIO }),
      makeContext()
    );

    const callOptions = bedrockClient.interpretQuery.mock.calls[0][2];
    expect(callOptions.previousScenario).toEqual(PREVIOUS_SCENARIO);
  });

  // 2.5 — Two requests with same previousScenario but different discountPercent produce different results
  test('two requests with the same previousScenario but different discountPercent produce different Result_Contracts', async () => {
    // First request: 10% discount
    bedrockClient.interpretQuery.mockResolvedValueOnce(V2_HIGH_CONFIDENCE(10));
    calculateMargin.mockResolvedValueOnce({
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(RESULT_10)
    });

    const res1 = await handler(
      makeEvent({ query: '10% discount', previousScenario: PREVIOUS_SCENARIO }),
      makeContext()
    );

    // Second request: 30% discount (same previousScenario)
    bedrockClient.interpretQuery.mockResolvedValueOnce(V2_HIGH_CONFIDENCE(30));
    calculateMargin.mockResolvedValueOnce({
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(RESULT_30)
    });

    const res2 = await handler(
      makeEvent({ query: '30% discount', previousScenario: PREVIOUS_SCENARIO }),
      makeContext()
    );

    expect(res1.statusCode).toBe(200);
    expect(res2.statusCode).toBe(200);

    const body1 = JSON.parse(res1.body);
    const body2 = JSON.parse(res2.body);

    // Both responses must carry a result
    expect(body1.result).toBeDefined();
    expect(body2.result).toBeDefined();

    // The scenario results must differ
    expect(body1.result).not.toEqual(body2.result);
    expect(body1.result.scenario.price).not.toBe(body2.result.scenario.price);
  });

  // 2.5 — Second request recalculates from scratch (calculateMargin is called once per request)
  test('each request triggers a fresh calculation — the previous result is not reused', async () => {
    bedrockClient.interpretQuery
      .mockResolvedValueOnce(V2_HIGH_CONFIDENCE(10))
      .mockResolvedValueOnce(V2_HIGH_CONFIDENCE(30));

    calculateMargin
      .mockResolvedValueOnce({
        statusCode: 200,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(RESULT_10)
      })
      .mockResolvedValueOnce({
        statusCode: 200,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(RESULT_30)
      });

    await handler(
      makeEvent({ query: '10% discount', previousScenario: PREVIOUS_SCENARIO }),
      makeContext()
    );

    await handler(
      makeEvent({ query: '30% discount', previousScenario: PREVIOUS_SCENARIO }),
      makeContext('second-request')
    );

    // calculateMargin must have been invoked exactly once per handler call
    expect(calculateMargin).toHaveBeenCalledTimes(2);

    // The two calls must have used different discount values in the body
    const body1 = JSON.parse(calculateMargin.mock.calls[0][0].body);
    const body2 = JSON.parse(calculateMargin.mock.calls[1][0].body);
    expect(body1.discountPercent).toBe(10);
    expect(body2.discountPercent).toBe(30);
  });
});

// ── Task 12.2 — compare_scenarios routing tests ───────────────────────────
// Validates: Requirements 4.3, 4.4

describe('handler — compare_scenarios routing', () => {
  const COMPARE_INTERPRETATION = {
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

  const SCENARIO_RESULT_1 = {
    base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
    scenario: { price: 2125, cost: 1350, profit: 775, marginPercent: 36.47 },
    classification: 'profitable_reduced_margin',
    delta: { profitPerUnit: -375, marginPoints: -9.53 },
    formulaVersion: '1.0'
  };

  const SCENARIO_RESULT_2 = {
    base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
    scenario: { price: 2500, cost: 2700, profit: -200, marginPercent: -8 },
    classification: 'unprofitable',
    delta: { profitPerUnit: -1350, marginPoints: -54 },
    formulaVersion: '1.0'
  };

  const SCENARIO_RESULT_TIE = {
    base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
    scenario: { price: 2125, cost: 1350, profit: 775, marginPercent: 36.47 },
    classification: 'profitable_reduced_margin',
    delta: { profitPerUnit: -375, marginPoints: -9.53 },
    formulaVersion: '1.0'
  };

  beforeEach(() => {
    jest.clearAllMocks();
    bedrockClient.initializeBedrockClient.mockReturnValue(MOCK_CONFIG);
    bedrockClient.explainResult.mockResolvedValue(MOCK_EXPLANATION);
    createDynamoDBClient.mockReturnValue({
      listProducts: jest.fn().mockResolvedValue(MOCK_PRODUCTS)
    });
  });

  // 4.3 — Two scenarios with different margins returns the correct winner
  test('two scenarios with different margins returns correct winner', async () => {
    bedrockClient.interpretQuery.mockResolvedValue(COMPARE_INTERPRETATION);
    calculateMargin.mockResolvedValue({
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenarios: [SCENARIO_RESULT_1, SCENARIO_RESULT_2] })
    });
    bedrockClient.explainComparison.mockResolvedValue({
      explanation: 'The 15% discount maintains a positive margin while 2x1 results in a loss.',
      recommendation: 'Use the 15% discount.',
      winner: 'discount'
    });

    const res = await handler(makeEvent({ query: 'compare 15% discount vs 2x1 for café mediano' }), makeContext());

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.intent).toBe('compare_scenarios');
    expect(body.scenarios).toHaveLength(2);
    expect(body.winner).toBe('discount');
    expect(typeof body.explanation).toBe('string');
    expect(body.explanation.length).toBeGreaterThan(0);
    expect(calculateMargin).toHaveBeenCalledTimes(1);
  });

  // 4.3 — Two scenarios with identical margins sets winner: null
  test('two scenarios with identical margins sets winner: null', async () => {
    bedrockClient.interpretQuery.mockResolvedValue(COMPARE_INTERPRETATION);
    calculateMargin.mockResolvedValue({
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenarios: [SCENARIO_RESULT_TIE, SCENARIO_RESULT_TIE] })
    });
    bedrockClient.explainComparison.mockResolvedValue({
      explanation: 'Both scenarios produce the same margin.',
      recommendation: 'Either option works equally.',
      winner: null
    });

    const res = await handler(makeEvent({ query: 'compare two identical promotions' }), makeContext());

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.intent).toBe('compare_scenarios');
    expect(body.winner).toBeNull();
    expect(calculateMargin).toHaveBeenCalledTimes(1);
  });

  // 4.4 — One failing scenario aborts the comparison with HTTP 400
  test('calculateMargin returning 400 aborts comparison and propagates HTTP 400', async () => {
    bedrockClient.interpretQuery.mockResolvedValue(COMPARE_INTERPRETATION);
    calculateMargin.mockResolvedValue({
      statusCode: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'INVALID_PARAMS', scenarioIndex: 1 })
    });

    const res = await handler(makeEvent({ query: 'compare bad scenarios' }), makeContext());

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.error).toBe('INVALID_PARAMS');
    expect(body.scenarioIndex).toBe(1);
    // explainComparison must not be called when calculation fails
    expect(bedrockClient.explainComparison).not.toHaveBeenCalled();
  });
});

// ── Task 14.2 — calculate_target_price routing tests ──────────────────────
// Validates: Requirements 5.1, 5.3

describe('handler — calculate_target_price routing', () => {
  const TARGET_PRICE_BASE = {
    intent: 'calculate_target_price',
    productId: 'cafe_mediano',
    targetMarginPercent: 40,
    discountPercent: null,
    quantity: null,
    scenarios: null,
    missingFields: [],
    confidence: 0.95,
    requiresConfirmation: false
  };

  const TARGET_PRICE_RESULT = {
    base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
    scenario: { requiredPrice: 2250, cost: 1350, profit: 900, marginPercent: 40 },
    classification: 'profitable',
    delta: { profitPerUnit: -250, marginPoints: -6 },
    formulaVersion: '1.0'
  };

  beforeEach(() => {
    jest.clearAllMocks();
    bedrockClient.initializeBedrockClient.mockReturnValue(MOCK_CONFIG);
    bedrockClient.explainResult.mockResolvedValue(MOCK_EXPLANATION);
    createDynamoDBClient.mockReturnValue({
      listProducts: jest.fn().mockResolvedValue(MOCK_PRODUCTS)
    });
  });

  // 5.1 — Valid targetMarginPercent returns Result_Contract with requiredPrice
  test('targetMarginPercent 40 returns Result_Contract containing scenario.requiredPrice', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({ ...TARGET_PRICE_BASE, targetMarginPercent: 40 });
    calculateMargin.mockResolvedValue({
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(TARGET_PRICE_RESULT)
    });

    const res = await handler(makeEvent({ query: 'What price do I need for a 40% margin?' }), makeContext());

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.intent).toBe('calculate_target_price');
    expect(body.result).toBeDefined();
    expect(body.result.scenario.requiredPrice).toBeDefined();
    expect(body.result.scenario.marginPercent).toBe(40);
    expect(calculateMargin).toHaveBeenCalledTimes(1);
  });

  // 5.3 — targetMarginPercent: 0 returns HTTP 400 with INVALID_TARGET_MARGIN
  test('targetMarginPercent 0 returns HTTP 400 with INVALID_TARGET_MARGIN', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({ ...TARGET_PRICE_BASE, targetMarginPercent: 0 });

    const res = await handler(makeEvent({ query: 'Price for 0% margin' }), makeContext());

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('INVALID_TARGET_MARGIN');
    expect(calculateMargin).not.toHaveBeenCalled();
  });

  // 5.3 — targetMarginPercent: 101 returns HTTP 400 with INVALID_TARGET_MARGIN
  test('targetMarginPercent 101 returns HTTP 400 with INVALID_TARGET_MARGIN', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({ ...TARGET_PRICE_BASE, targetMarginPercent: 101 });

    const res = await handler(makeEvent({ query: 'Price for 101% margin' }), makeContext());

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('INVALID_TARGET_MARGIN');
    expect(calculateMargin).not.toHaveBeenCalled();
  });

  // 5.1 / 5.3 — missing targetMarginPercent triggers clarification (missingFields check), not an error
  test('missingFields: ["targetMarginPercent"] returns clarification, not INVALID_TARGET_MARGIN', async () => {
    bedrockClient.interpretQuery.mockResolvedValue({
      ...TARGET_PRICE_BASE,
      targetMarginPercent: null,
      missingFields: ['targetMarginPercent']
    });

    const res = await handler(makeEvent({ query: 'What price do I need?' }), makeContext());

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.clarificationNeeded).toBe(true);
    expect(typeof body.clarificationQuestion).toBe('string');
    expect(body.clarificationQuestion.length).toBeGreaterThan(0);
    expect(calculateMargin).not.toHaveBeenCalled();
  });
});

// ── Task 17.1 — Bedrock-unavailable fallback flag ─────────────────────────
// Validates: Requirements 6.4, 7.1, 7.3

describe('handler — Bedrock unavailable returns fallbackAvailable: true', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    bedrockClient.initializeBedrockClient.mockReturnValue(MOCK_CONFIG);
    createDynamoDBClient.mockReturnValue({
      listProducts: jest.fn().mockResolvedValue(MOCK_PRODUCTS)
    });
  });

  test('returns HTTP 503 with fallbackAvailable: true when interpretQuery throws BEDROCK_UNAVAILABLE', async () => {
    const bedrockError = new Error('Bedrock service unavailable');
    bedrockError.code = 'BEDROCK_UNAVAILABLE';
    bedrockError.statusCode = 503;
    bedrockClient.interpretQuery.mockRejectedValueOnce(bedrockError);

    const res = await handler(makeEvent({ query: '20% discount on café mediano?' }), makeContext());

    expect(res.statusCode).toBe(503);
    const body = JSON.parse(res.body);
    expect(body.fallbackAvailable).toBe(true);
  });
});
