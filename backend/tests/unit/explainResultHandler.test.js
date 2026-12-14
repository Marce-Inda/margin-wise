/**
 * Unit tests for explainResultHandler
 *
 * Validates: RF-10, Req-11, Req-16
 */

'use strict';

// ── Mocks ──────────────────────────────────────────────────────────────────

jest.mock('../../src/lib/bedrockClient');
jest.mock('../../src/config/env', () => ({
  getConfig: () => ({
    bedrockModelId: 'anthropic.claude-3-haiku-20240307-v1:0',
    awsRegion: 'us-east-1',
    environment: 'dev'
  })
}));

const bedrockClient = require('../../src/lib/bedrockClient');
const { handler, parseBody, truncate } = require('../../src/handlers/explainResultHandler');

// ── Fixtures ───────────────────────────────────────────────────────────────

const VALID_RESULT_CONTRACT = {
  base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
  scenario: { price: 2000, cost: 1350, profit: 650, marginPercent: 32.5 },
  classification: 'profitable_reduced_margin',
  delta: { profitPerUnit: -500, marginPoints: -13.5 },
  formulaVersion: '1.0'
};

const MOCK_EXPLANATION = {
  explanation: 'Applying a 20% discount reduces your margin by 13.5 percentage points.',
  recommendation: 'Proceed with caution.',
  sentiment: 'neutral'
};

function makeEvent(body) {
  return { body: typeof body === 'string' ? body : JSON.stringify(body) };
}

function makeContext(id = 'test-request-id') {
  return { awsRequestId: id };
}

// ── truncate helper ────────────────────────────────────────────────────────

describe('truncate', () => {
  test('returns the original string when it is within the limit', () => {
    expect(truncate('hello', 10)).toBe('hello');
  });

  test('returns exactly maxLength characters when string equals limit', () => {
    const s = 'a'.repeat(1000);
    expect(truncate(s, 1000)).toBe(s);
    expect(truncate(s, 1000).length).toBe(1000);
  });

  test('truncates and appends ellipsis when string exceeds limit', () => {
    const result = truncate('a'.repeat(1001), 1000);
    expect(result.length).toBe(1000);
    expect(result.endsWith('…')).toBe(true);
  });

  test('truncates a 1001-character string to exactly 1000 characters', () => {
    const long = 'x'.repeat(1001);
    const result = truncate(long, 1000);
    expect(result.length).toBe(1000);
  });
});

// ── parseBody ──────────────────────────────────────────────────────────────

describe('parseBody', () => {
  test('returns error when body is missing', () => {
    expect(parseBody({})).toMatchObject({ error: true, code: 'MISSING_BODY' });
  });

  test('returns error when body is invalid JSON', () => {
    expect(parseBody({ body: 'not-json' })).toMatchObject({ error: true, code: 'INVALID_JSON' });
  });

  test('returns error when result field is missing', () => {
    expect(parseBody({ body: JSON.stringify({}) })).toMatchObject({ error: true, code: 'MISSING_RESULT' });
  });

  test('returns error when result is not an object', () => {
    expect(parseBody({ body: JSON.stringify({ result: 'text' }) })).toMatchObject({ error: true, code: 'MISSING_RESULT' });
  });

  test('returns error when result is an array', () => {
    expect(parseBody({ body: JSON.stringify({ result: [] }) })).toMatchObject({ error: true, code: 'MISSING_RESULT' });
  });

  test('returns error when tone is an invalid value', () => {
    expect(
      parseBody({ body: JSON.stringify({ result: VALID_RESULT_CONTRACT, tone: 'aggressive' }) })
    ).toMatchObject({ error: true, code: 'INVALID_TONE' });
  });

  test('defaults tone to professional when not provided', () => {
    const r = parseBody({ body: JSON.stringify({ result: VALID_RESULT_CONTRACT }) });
    expect(r.tone).toBe('professional');
    expect(r.error).toBeUndefined();
  });

  test('accepts casual tone', () => {
    const r = parseBody({ body: JSON.stringify({ result: VALID_RESULT_CONTRACT, tone: 'casual' }) });
    expect(r.tone).toBe('casual');
    expect(r.error).toBeUndefined();
  });

  test('returns result object on success', () => {
    const r = parseBody({ body: JSON.stringify({ result: VALID_RESULT_CONTRACT }) });
    expect(r.result).toEqual(VALID_RESULT_CONTRACT);
  });
});

// ── handler ────────────────────────────────────────────────────────────────

describe('handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    bedrockClient.initializeBedrockClient.mockReturnValue({});
    bedrockClient.explainResult.mockResolvedValue(MOCK_EXPLANATION);
  });

  // ── 400 — missing / invalid body ──────────────────────────────────────────

  test('returns 400 when body is missing', async () => {
    const res = await handler({}, makeContext());
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('MISSING_BODY');
  });

  test('returns 400 when body is invalid JSON', async () => {
    const res = await handler({ body: 'not-json' }, makeContext());
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('INVALID_JSON');
  });

  test('returns 400 when result field is missing', async () => {
    const res = await handler(makeEvent({ tone: 'professional' }), makeContext());
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('MISSING_RESULT');
  });

  // ── 400 — invalid Result_Contract ─────────────────────────────────────────

  test('returns 400 with INVALID_RESULT_CONTRACT when base field is missing', async () => {
    const badResult = { ...VALID_RESULT_CONTRACT };
    delete badResult.base;
    const res = await handler(makeEvent({ result: badResult }), makeContext());
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.error).toBe('INVALID_RESULT_CONTRACT');
    expect(body.fields).toBeInstanceOf(Array);
    expect(body.fields.length).toBeGreaterThan(0);
  });

  test('returns 400 when scenario field is missing', async () => {
    const badResult = { ...VALID_RESULT_CONTRACT };
    delete badResult.scenario;
    const res = await handler(makeEvent({ result: badResult }), makeContext());
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('INVALID_RESULT_CONTRACT');
  });

  test('returns 400 when classification field is missing', async () => {
    const badResult = { ...VALID_RESULT_CONTRACT };
    delete badResult.classification;
    const res = await handler(makeEvent({ result: badResult }), makeContext());
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('INVALID_RESULT_CONTRACT');
  });

  test('returns 400 when delta field is missing', async () => {
    const badResult = { ...VALID_RESULT_CONTRACT };
    delete badResult.delta;
    const res = await handler(makeEvent({ result: badResult }), makeContext());
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('INVALID_RESULT_CONTRACT');
  });

  test('returns 400 when formulaVersion field is missing', async () => {
    const badResult = { ...VALID_RESULT_CONTRACT };
    delete badResult.formulaVersion;
    const res = await handler(makeEvent({ result: badResult }), makeContext());
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('INVALID_RESULT_CONTRACT');
  });

  test('returns 400 when base.marginPercent is missing', async () => {
    const badResult = {
      ...VALID_RESULT_CONTRACT,
      base: { price: 2500, cost: 1350, profit: 1150 } // missing marginPercent
    };
    const res = await handler(makeEvent({ result: badResult }), makeContext());
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error).toBe('INVALID_RESULT_CONTRACT');
  });

  // ── 503 — Bedrock failures ────────────────────────────────────────────────

  test('returns 503 when initializeBedrockClient throws', async () => {
    bedrockClient.initializeBedrockClient.mockImplementation(() => {
      throw new Error('Init failed');
    });

    const res = await handler(makeEvent({ result: VALID_RESULT_CONTRACT }), makeContext());
    expect(res.statusCode).toBe(503);
    const body = JSON.parse(res.body);
    expect(body.error).toBe('BEDROCK_UNAVAILABLE');
    expect(body.message).toContain('numeric results');
  });

  test('returns 503 when explainResult throws', async () => {
    const err = new Error('Throttled');
    err.code = 'BEDROCK_THROTTLED';
    bedrockClient.explainResult.mockRejectedValue(err);

    const res = await handler(makeEvent({ result: VALID_RESULT_CONTRACT }), makeContext());
    expect(res.statusCode).toBe(503);
    expect(JSON.parse(res.body).error).toBe('BEDROCK_UNAVAILABLE');
  });

  test('returns 503 when explainResult throws any error', async () => {
    bedrockClient.explainResult.mockRejectedValue(new Error('Unexpected'));

    const res = await handler(makeEvent({ result: VALID_RESULT_CONTRACT }), makeContext());
    expect(res.statusCode).toBe(503);
  });

  // ── 200 — successful flow ─────────────────────────────────────────────────

  test('returns 200 with explanation, recommendation, and sentiment on success', async () => {
    const res = await handler(makeEvent({ result: VALID_RESULT_CONTRACT }), makeContext());
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.explanation).toBe(MOCK_EXPLANATION.explanation);
    expect(body.recommendation).toBe(MOCK_EXPLANATION.recommendation);
    expect(body.sentiment).toBe(MOCK_EXPLANATION.sentiment);
  });

  test('includes CORS header in 200 response', async () => {
    const res = await handler(makeEvent({ result: VALID_RESULT_CONTRACT }), makeContext());
    expect(res.headers['Access-Control-Allow-Origin']).toBe('*');
  });

  test('includes CORS header in 400 response', async () => {
    const res = await handler({}, makeContext());
    expect(res.headers['Access-Control-Allow-Origin']).toBe('*');
  });

  test('includes CORS header in 503 response', async () => {
    bedrockClient.explainResult.mockRejectedValue(new Error('fail'));
    const res = await handler(makeEvent({ result: VALID_RESULT_CONTRACT }), makeContext());
    expect(res.headers['Access-Control-Allow-Origin']).toBe('*');
  });

  test('passes professional tone to explainResult', async () => {
    await handler(makeEvent({ result: VALID_RESULT_CONTRACT, tone: 'professional' }), makeContext());
    expect(bedrockClient.explainResult).toHaveBeenCalledWith(
      expect.anything(),
      VALID_RESULT_CONTRACT,
      expect.objectContaining({ tone: 'professional' })
    );
  });

  test('passes casual tone to explainResult', async () => {
    await handler(makeEvent({ result: VALID_RESULT_CONTRACT, tone: 'casual' }), makeContext());
    expect(bedrockClient.explainResult).toHaveBeenCalledWith(
      expect.anything(),
      VALID_RESULT_CONTRACT,
      expect.objectContaining({ tone: 'casual' })
    );
  });

  test('defaults to professional tone when tone is omitted', async () => {
    await handler(makeEvent({ result: VALID_RESULT_CONTRACT }), makeContext());
    expect(bedrockClient.explainResult).toHaveBeenCalledWith(
      expect.anything(),
      VALID_RESULT_CONTRACT,
      expect.objectContaining({ tone: 'professional' })
    );
  });

  // ── Req-16: explanation length cap ───────────────────────────────────────
  // The "detailed" style has a 1000-character limit; use it to test the cap.

  test('truncates explanation longer than 1000 characters to exactly 1000 for "detailed" style', async () => {
    const longExplanation = 'x'.repeat(1500);
    bedrockClient.explainResult.mockResolvedValue({
      ...MOCK_EXPLANATION,
      explanation: longExplanation
    });

    const res = await handler(
      makeEvent({ result: VALID_RESULT_CONTRACT, responseStyle: 'detailed' }),
      makeContext()
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.explanation.length).toBe(1000);
    expect(body.explanation.endsWith('…')).toBe(true);
  });

  test('does not truncate explanation of exactly 1000 characters for "detailed" style', async () => {
    const exactExplanation = 'a'.repeat(1000);
    bedrockClient.explainResult.mockResolvedValue({
      ...MOCK_EXPLANATION,
      explanation: exactExplanation
    });

    const res = await handler(
      makeEvent({ result: VALID_RESULT_CONTRACT, responseStyle: 'detailed' }),
      makeContext()
    );
    const body = JSON.parse(res.body);
    expect(body.explanation).toBe(exactExplanation);
    expect(body.explanation.length).toBe(1000);
  });

  test('does not truncate explanation shorter than 1000 characters', async () => {
    const shortExplanation = 'Short explanation text.';
    bedrockClient.explainResult.mockResolvedValue({
      ...MOCK_EXPLANATION,
      explanation: shortExplanation
    });

    const res = await handler(makeEvent({ result: VALID_RESULT_CONTRACT }), makeContext());
    const body = JSON.parse(res.body);
    expect(body.explanation).toBe(shortExplanation);
  });

  // ── requestId forwarding ─────────────────────────────────────────────────

  test('passes requestId from Lambda context to explainResult', async () => {
    await handler(makeEvent({ result: VALID_RESULT_CONTRACT }), makeContext('my-request-123'));
    expect(bedrockClient.explainResult).toHaveBeenCalledWith(
      expect.anything(),
      VALID_RESULT_CONTRACT,
      expect.objectContaining({ requestId: 'my-request-123' })
    );
  });
});

// ── Task 8.3 — Response style truncation & defaults ───────────────────────
// Validates: Requirements 3.3, 3.6

describe('handler — responseStyle limits (task 8.3)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    bedrockClient.initializeBedrockClient.mockReturnValue({});
  });

  test('truncates explanation to 150 characters when responseStyle is "short"', async () => {
    // Return an explanation that exceeds the short limit
    bedrockClient.explainResult.mockResolvedValue({
      ...MOCK_EXPLANATION,
      explanation: 'x'.repeat(300)
    });

    const res = await handler(
      makeEvent({ result: VALID_RESULT_CONTRACT, responseStyle: 'short' }),
      makeContext()
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.explanation.length).toBe(150);
    expect(body.explanation.endsWith('…')).toBe(true);
  });

  test('uses "business" style (500-char limit) when neither responseStyle nor tone is provided', async () => {
    // 600 chars — exceeds business limit (500) but stays under detailed (1000)
    bedrockClient.explainResult.mockResolvedValue({
      ...MOCK_EXPLANATION,
      explanation: 'b'.repeat(600)
    });

    const res = await handler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.explanation.length).toBe(500);
    expect(body.explanation.endsWith('…')).toBe(true);
  });

  test('passes responseStyle "business" to explainResult when no style is given', async () => {
    bedrockClient.explainResult.mockResolvedValue(MOCK_EXPLANATION);

    await handler(makeEvent({ result: VALID_RESULT_CONTRACT }), makeContext());

    expect(bedrockClient.explainResult).toHaveBeenCalledWith(
      expect.anything(),
      VALID_RESULT_CONTRACT,
      expect.objectContaining({ responseStyle: 'business' })
    );
  });

  test('legacy tone "professional" maps to responseStyle "business" (500-char limit)', async () => {
    bedrockClient.explainResult.mockResolvedValue({
      ...MOCK_EXPLANATION,
      explanation: 'p'.repeat(600)
    });

    const res = await handler(
      makeEvent({ result: VALID_RESULT_CONTRACT, tone: 'professional' }),
      makeContext()
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    // business limit is 500
    expect(body.explanation.length).toBe(500);

    // Confirm the style forwarded to explainResult
    expect(bedrockClient.explainResult).toHaveBeenCalledWith(
      expect.anything(),
      VALID_RESULT_CONTRACT,
      expect.objectContaining({ responseStyle: 'business' })
    );
  });

  test('legacy tone "casual" maps to responseStyle "beginner" (500-char limit)', async () => {
    bedrockClient.explainResult.mockResolvedValue({
      ...MOCK_EXPLANATION,
      explanation: 'c'.repeat(600)
    });

    const res = await handler(
      makeEvent({ result: VALID_RESULT_CONTRACT, tone: 'casual' }),
      makeContext()
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    // beginner limit is 500
    expect(body.explanation.length).toBe(500);

    expect(bedrockClient.explainResult).toHaveBeenCalledWith(
      expect.anything(),
      VALID_RESULT_CONTRACT,
      expect.objectContaining({ responseStyle: 'beginner' })
    );
  });
});

// ── Task 8.4 — Enriched context forwarding ────────────────────────────────
// Validates: Requirements 3.4, 3.5, 5.2

describe('handler — enriched context forwarding (task 8.4)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    bedrockClient.initializeBedrockClient.mockReturnValue({});
    bedrockClient.explainResult.mockResolvedValue(MOCK_EXPLANATION);
  });

  test('forwards promotionContext with promotionType "two_for_one" to explainResult', async () => {
    const promotionContext = { promotionType: 'two_for_one', quantity: 2 };

    await handler(
      makeEvent({ result: VALID_RESULT_CONTRACT, promotionContext }),
      makeContext()
    );

    expect(bedrockClient.explainResult).toHaveBeenCalledWith(
      expect.anything(),
      VALID_RESULT_CONTRACT,
      expect.objectContaining({ promotionContext })
    );
  });

  test('forwards targetPriceContext with requiredPrice to explainResult', async () => {
    const targetPriceContext = { requiredPrice: 1800, currency: 'ARS' };

    await handler(
      makeEvent({ result: VALID_RESULT_CONTRACT, targetPriceContext }),
      makeContext()
    );

    expect(bedrockClient.explainResult).toHaveBeenCalledWith(
      expect.anything(),
      VALID_RESULT_CONTRACT,
      expect.objectContaining({ targetPriceContext })
    );
  });

  test('succeeds without error when promotionContext is absent', async () => {
    // No promotionContext in the request body
    const res = await handler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );

    expect(res.statusCode).toBe(200);

    // explainResult should still be called, with promotionContext null
    expect(bedrockClient.explainResult).toHaveBeenCalledWith(
      expect.anything(),
      VALID_RESULT_CONTRACT,
      expect.objectContaining({ promotionContext: null })
    );
  });

  test('succeeds without error when targetPriceContext is absent', async () => {
    const res = await handler(
      makeEvent({ result: VALID_RESULT_CONTRACT }),
      makeContext()
    );

    expect(res.statusCode).toBe(200);

    expect(bedrockClient.explainResult).toHaveBeenCalledWith(
      expect.anything(),
      VALID_RESULT_CONTRACT,
      expect.objectContaining({ targetPriceContext: null })
    );
  });
});

// ── Task 17.1 — Bedrock-unavailable fallback flag ─────────────────────────
// Validates: Requirements 6.4, 7.1, 7.3

describe('handler — Bedrock unavailable returns fallbackAvailable: true', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    bedrockClient.initializeBedrockClient.mockReturnValue({});
  });

  test('returns HTTP 503 with fallbackAvailable: true when explainResult throws BEDROCK_UNAVAILABLE', async () => {
    const bedrockError = new Error('Bedrock service unavailable');
    bedrockError.code = 'BEDROCK_UNAVAILABLE';
    bedrockError.statusCode = 503;
    bedrockClient.explainResult.mockRejectedValueOnce(bedrockError);

    const res = await handler(makeEvent({ result: VALID_RESULT_CONTRACT }), makeContext());

    expect(res.statusCode).toBe(503);
    const body = JSON.parse(res.body);
    expect(body.fallbackAvailable).toBe(true);
  });
});
