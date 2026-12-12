/**
 * listProductsHandler — AWS Lambda handler
 *
 * Returns the product catalog with pre-calculated base margin metrics.
 * Supports optional filtering by product origin ("all", "demo", "custom").
 *
 * On DynamoDB unavailability (timeout / 503), falls back to the demo products
 * from constants.js and sets `fallback: true` in the response body, so the
 * caller always receives a usable product list.
 *
 * Requirements: RF-01, Req-13 AC-1
 */

'use strict';

const { createDynamoDBClient } = require('../lib/dynamodbClient');
const { calculateMarginForProduct } = require('../lib/pricingEngine');
const { DEMO_PRODUCTS } = require('../config/constants');

// Error codes that indicate the database is temporarily unreachable.
// These trigger the fallback path instead of a hard error.
const FALLBACK_CODES = new Set([
  'DYNAMODB_UNAVAILABLE',
  'DYNAMODB_ERROR'
]);

// Valid filter values accepted by the API.
const VALID_FILTERS = new Set(['all', 'demo', 'custom']);

/**
 * Compute displayable margin metrics for a single product using pricingEngine.
 *
 * Returns null (and logs a warning) if the product's price is zero or the
 * engine throws, so a single bad product does not break the entire list.
 *
 * @param {object} product
 * @returns {{ costBase: number, currentMarginPercent: number, commissionAmountAtCurrentPrice: number } | null}
 */
function computeFields(product) {
  try {
    const { costBase, commission, marginPercent } = calculateMarginForProduct(product);

    return {
      // Req-13 AC-5: cost_base, currentMarginPercent, commissionAmountAtCurrentPrice
      costBase: Number(costBase.toFixed(2)),
      currentMarginPercent: Number(marginPercent.toFixed(2)),
      commissionAmountAtCurrentPrice: Number(commission.toFixed(2))
    };
  } catch (err) {
    // Structured log — no pricing data, only the product id and reason.
    console.warn(JSON.stringify({
      level: 'warn',
      handler: 'listProductsHandler',
      event: 'computeFields_skipped',
      productId: product.productId,
      reason: err.message
    }));
    return null;
  }
}

/**
 * Attach computedFields to each product in the array.
 * Products for which the engine fails receive `computedFields: null`.
 *
 * @param {object[]} products
 * @returns {object[]}
 */
function enrichProducts(products) {
  return products.map(product => ({
    ...product,
    computedFields: computeFields(product)
  }));
}

/**
 * Parse the `filter` parameter from event.body.
 * Defaults to "all" when the body is absent, empty, or the field is missing.
 * Returns null when the value is present but invalid.
 *
 * @param {object} event - Lambda event object
 * @returns {{ filter: string } | { error: string }}
 */
function parseFilter(event) {
  let filter = 'all';

  if (event.body) {
    let body;
    try {
      body = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
    } catch {
      return { error: 'Request body must be valid JSON' };
    }

    if (body.filter !== undefined) {
      if (!VALID_FILTERS.has(body.filter)) {
        return { error: `filter must be one of: ${[...VALID_FILTERS].join(', ')}` };
      }
      filter = body.filter;
    }
  }

  return { filter };
}

/**
 * Build a standard Lambda proxy response.
 *
 * @param {number} statusCode
 * @param {object} body
 * @returns {object}
 */
function response(statusCode, body) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*'
    },
    body: JSON.stringify(body)
  };
}

/**
 * Lambda handler — list products with pre-computed margin fields.
 *
 * @param {object} event   - API Gateway proxy event
 * @param {object} context - Lambda context
 * @returns {Promise<object>} Lambda proxy response
 */
async function handler(event, context) {
  const requestId = (context && context.awsRequestId) || 'local';

  console.log(JSON.stringify({
    level: 'info',
    handler: 'listProductsHandler',
    event: 'request_received',
    requestId
  }));

  // ── 1. Parse and validate filter ─────────────────────────────────────────
  const parsed = parseFilter(event);
  if (parsed.error) {
    return response(400, {
      error: true,
      code: 'INVALID_FILTER',
      message: parsed.error
    });
  }
  const { filter } = parsed;

  // ── 2. Fetch from DynamoDB ────────────────────────────────────────────────
  try {
    const dbClient = createDynamoDBClient();
    const products = await dbClient.listProducts(filter);

    const enriched = enrichProducts(products);

    console.log(JSON.stringify({
      level: 'info',
      handler: 'listProductsHandler',
      event: 'products_listed',
      count: enriched.length,
      filter,
      requestId
    }));

    return response(200, {
      products: enriched,
      count: enriched.length,
      filter
    });

  } catch (err) {
    // ── 3. Fallback on timeout / unavailability ───────────────────────────
    const code = (err && err.code) || 'UNKNOWN_ERROR';

    if (FALLBACK_CODES.has(code)) {
      console.error(JSON.stringify({
        level: 'error',
        handler: 'listProductsHandler',
        event: 'dynamodb_unavailable_fallback',
        code,
        requestId
      }));

      // Apply the requested filter to the in-memory demo products.
      let fallbackProducts = DEMO_PRODUCTS;
      if (filter === 'custom') {
        // No custom products available in fallback mode.
        fallbackProducts = [];
      }
      // filter === 'demo' or 'all' → return all three demo products.

      const enriched = enrichProducts(fallbackProducts);

      return response(200, {
        products: enriched,
        count: enriched.length,
        filter,
        fallback: true,
        fallbackReason: 'Product database temporarily unavailable. Showing demo products.'
      });
    }

    // ── 4. Unexpected errors → 500 ────────────────────────────────────────
    console.error(JSON.stringify({
      level: 'error',
      handler: 'listProductsHandler',
      event: 'unexpected_error',
      code,
      requestId
    }));

    return response(500, {
      error: true,
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred. Please try again later.'
    });
  }
}

module.exports = { handler };
