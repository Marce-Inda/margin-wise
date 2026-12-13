/**
 * Tests for frontend/src/js/api.js — APIClient
 *
 * Covers: Req-13 AC-1/2/3 (product endpoints)
 *         Req-14 AC-1     (discount simulation endpoint)
 *         Req-15          (natural language / interpret endpoint)
 *         Req-16          (explain result endpoint)
 *
 * Uses Jest's global.fetch mock — no real network calls are made.
 */

const APIClient = require('../src/js/api');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build a minimal fetch mock that resolves with the given status and body.
 *
 * @param {number} status  HTTP status code
 * @param {*}      body    Value that will be returned by response.json()
 * @returns {jest.Mock}
 */
function mockFetch(status, body) {
  return jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: jest.fn().mockResolvedValue(body),
  });
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

let client;

beforeEach(() => {
  // Create a fresh client pointing at a stable base URL for every test.
  client = new APIClient('http://test-api.example.com');
});

afterEach(() => {
  jest.resetAllMocks();
});

// ---------------------------------------------------------------------------
// listProducts — Req-13 AC-1
// ---------------------------------------------------------------------------
describe('listProducts()', () => {
  test('calls GET /api/products with default filter=all', async () => {
    const payload = { products: [{ productId: 'cafe_mediano', name: 'Café Mediano' }] };
    global.fetch = mockFetch(200, payload);

    const result = await client.listProducts();

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe('http://test-api.example.com/api/products?filter=all');
    expect(options.method).toBe('GET');
    expect(result).toEqual(payload);
  });

  test('passes an explicit filter param through the query string', async () => {
    global.fetch = mockFetch(200, { products: [] });

    await client.listProducts('demo');

    const [url] = global.fetch.mock.calls[0];
    expect(url).toContain('filter=demo');
  });

  test('returns the parsed JSON body on success', async () => {
    const payload = { products: [{ productId: 'tostada', name: 'Tostada' }] };
    global.fetch = mockFetch(200, payload);

    const result = await client.listProducts();

    expect(result.products).toHaveLength(1);
    expect(result.products[0].productId).toBe('tostada');
  });
});

// ---------------------------------------------------------------------------
// calculateMargin — Req-14 AC-1
// ---------------------------------------------------------------------------
describe('calculateMargin()', () => {
  test('calls POST /api/scenarios/discount (route updated per task 10.1)', async () => {
    global.fetch = mockFetch(200, { base: { marginPercent: 46 } });

    await client.calculateMargin('cafe_mediano');

    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe('http://test-api.example.com/api/scenarios/discount');
    expect(options.method).toBe('POST');
  });

  test('sends productId in the request body', async () => {
    global.fetch = mockFetch(200, {});

    await client.calculateMargin('cafe_mediano');

    const [, options] = global.fetch.mock.calls[0];
    const body = JSON.parse(options.body);
    expect(body.productId).toBe('cafe_mediano');
  });

  test('merges optional params into the request body', async () => {
    global.fetch = mockFetch(200, {});

    await client.calculateMargin('cafe_mediano', { price: 3000 });

    const [, options] = global.fetch.mock.calls[0];
    const body = JSON.parse(options.body);
    expect(body.productId).toBe('cafe_mediano');
    expect(body.price).toBe(3000);
  });

  test('returns the parsed result contract', async () => {
    const contract = { base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 } };
    global.fetch = mockFetch(200, contract);

    const result = await client.calculateMargin('cafe_mediano');

    expect(result).toEqual(contract);
  });
});

// ---------------------------------------------------------------------------
// 503 → BedrockError mapping — Req-15 / Req-16
// ---------------------------------------------------------------------------
describe('HTTP 503 → BedrockError', () => {
  test('throws an error with type BedrockError on 503', async () => {
    global.fetch = mockFetch(503, { message: 'Bedrock unavailable', code: 'SERVICE_UNAVAILABLE' });

    await expect(client.explainResult({})).rejects.toMatchObject({
      type: 'BedrockError',
    });
  });

  test('error.status is 503', async () => {
    global.fetch = mockFetch(503, { message: 'Bedrock unavailable' });

    await expect(client.explainResult({})).rejects.toMatchObject({
      status: 503,
    });
  });

  test('error.code reflects the server-supplied code', async () => {
    global.fetch = mockFetch(503, { code: 'SERVICE_UNAVAILABLE' });

    await expect(client.explainResult({})).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
  });

  test('interpretQuery also maps 503 to BedrockError', async () => {
    global.fetch = mockFetch(503, { message: 'AI service down' });

    await expect(client.interpretQuery('test query')).rejects.toMatchObject({
      type: 'BedrockError',
    });
  });
});

// ---------------------------------------------------------------------------
// X-Request-ID header — present on every request
// ---------------------------------------------------------------------------
describe('X-Request-ID header', () => {
  test('listProducts includes X-Request-ID header', async () => {
    global.fetch = mockFetch(200, { products: [] });

    await client.listProducts();

    const [, options] = global.fetch.mock.calls[0];
    expect(options.headers).toHaveProperty('X-Request-ID');
    expect(typeof options.headers['X-Request-ID']).toBe('string');
    expect(options.headers['X-Request-ID']).not.toBe('');
  });

  test('calculateMargin includes X-Request-ID header', async () => {
    global.fetch = mockFetch(200, {});

    await client.calculateMargin('cafe_mediano');

    const [, options] = global.fetch.mock.calls[0];
    expect(options.headers).toHaveProperty('X-Request-ID');
    expect(options.headers['X-Request-ID']).not.toBe('');
  });

  test('explainResult includes X-Request-ID header', async () => {
    global.fetch = mockFetch(200, { explanation: 'Good margin.' });

    await client.explainResult({ base: {} });

    const [, options] = global.fetch.mock.calls[0];
    expect(options.headers).toHaveProperty('X-Request-ID');
  });

  test('each request receives a distinct X-Request-ID', async () => {
    global.fetch = mockFetch(200, { products: [] });

    await client.listProducts();
    await client.listProducts();

    const id1 = global.fetch.mock.calls[0][1].headers['X-Request-ID'];
    const id2 = global.fetch.mock.calls[1][1].headers['X-Request-ID'];
    expect(id1).not.toBe(id2);
  });
});

// ---------------------------------------------------------------------------
// Non-2xx errors (not 503) → ApiError
// ---------------------------------------------------------------------------
describe('non-2xx responses → ApiError', () => {
  test('404 throws an ApiError', async () => {
    global.fetch = mockFetch(404, { message: 'Product not found', code: 'NOT_FOUND' });

    await expect(client.getProduct('missing')).rejects.toMatchObject({
      type: 'ApiError',
      status: 404,
    });
  });

  test('500 throws an ApiError', async () => {
    global.fetch = mockFetch(500, { message: 'Internal error' });

    await expect(client.listProducts()).rejects.toMatchObject({
      type: 'ApiError',
      status: 500,
    });
  });
});
