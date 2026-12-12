/**
 * createProductHandler — AWS Lambda handler
 *
 * Accepts a JSON body with product fields, validates them, generates a
 * productId from the name when one is not provided, and writes the product
 * to DynamoDB.
 *
 * Response codes:
 *   201 – Product created successfully.
 *   400 – Request body is missing, malformed JSON, or fails field-level validation.
 *   409 – A product with the same productId already exists.
 *   500 – Unexpected server error.
 *
 * Requirements: RF-01, Req-1 AC-4, Req-13 AC-3, Req-13 AC-4,
 *               Req-13 AC-6, Req-13 AC-7
 */

'use strict';

const { createDynamoDBClient } = require('../lib/dynamodbClient');
const { validateProduct, validateProductId } = require('../lib/validation');

/**
 * Convert a product name to a URL-safe kebab-case productId.
 *
 * Steps:
 *   1. Normalise to NFD so accented characters become base + combining mark.
 *   2. Strip combining diacritical marks (U+0300–U+036F).
 *   3. Lower-case the result.
 *   4. Replace every run of non-alphanumeric characters with a single hyphen.
 *   5. Trim leading/trailing hyphens.
 *
 * Examples:
 *   "Café Mediano"  → "cafe-mediano"
 *   "Medialunas 2x1" → "medialunas-2x1"
 *   "  Cortado  "   → "cortado"
 *
 * @param {string} name - Human-readable product name
 * @returns {string} kebab-case identifier
 */
function generateProductId(name) {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // strip diacritics
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')    // non-alphanumeric runs → hyphen
    .replace(/^-+|-+$/g, '');        // trim edge hyphens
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
 * Lambda handler — create a new product.
 *
 * @param {object} event   - API Gateway proxy event
 * @param {object} context - Lambda context
 * @returns {Promise<object>} Lambda proxy response
 */
async function handler(event, context) {
  const requestId = (context && context.awsRequestId) || 'local';

  console.log(JSON.stringify({
    level: 'info',
    handler: 'createProductHandler',
    event: 'request_received',
    requestId
  }));

  // ── 1. Parse request body ─────────────────────────────────────────────────
  if (!event.body) {
    return response(400, {
      error: true,
      code: 'MISSING_BODY',
      message: 'Request body is required'
    });
  }

  let body;
  try {
    body = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
  } catch {
    return response(400, {
      error: true,
      code: 'INVALID_JSON',
      message: 'Request body must be valid JSON'
    });
  }

  // ── 2. Generate productId when not provided ────────────────────────────────
  // The name field must be present for ID generation; full validation follows.
  if (!body.productId) {
    if (typeof body.name === 'string' && body.name.trim().length > 0) {
      body.productId = generateProductId(body.name);
    }
    // If name is also missing, validateProduct will surface the error below.
  }

  // ── 3. Validate the full product payload ──────────────────────────────────
  const validation = validateProduct(body);
  if (!validation.valid) {
    console.log(JSON.stringify({
      level: 'info',
      handler: 'createProductHandler',
      event: 'validation_failed',
      requestId
    }));

    return response(400, {
      error: true,
      code: 'VALIDATION_ERROR',
      message: 'Product validation failed',
      errors: validation.errors
    });
  }

  // ── 4. Validate generated/provided productId format ───────────────────────
  const idValidation = validateProductId(body.productId);
  if (!idValidation.valid) {
    return response(400, {
      error: true,
      code: 'VALIDATION_ERROR',
      message: 'Invalid productId format',
      errors: { productId: idValidation.error }
    });
  }

  // ── 5. Write to DynamoDB ──────────────────────────────────────────────────
  try {
    const dbClient = createDynamoDBClient();
    const created = await dbClient.createProduct(body);

    console.log(JSON.stringify({
      level: 'info',
      handler: 'createProductHandler',
      event: 'product_created',
      requestId
    }));

    return response(201, { product: created });

  } catch (err) {
    // ── 6. Duplicate productId ───────────────────────────────────────────────
    if (err && err.code === 'PRODUCT_ALREADY_EXISTS') {
      return response(409, {
        error: true,
        code: 'PRODUCT_ALREADY_EXISTS',
        message: err.message || `Product with ID "${body.productId}" already exists`
      });
    }

    // ── 7. Validation surfaced by DynamoDB layer ─────────────────────────────
    if (err && err.code === 'VALIDATION_ERROR') {
      return response(400, {
        error: true,
        code: 'VALIDATION_ERROR',
        message: err.message || 'Product validation failed',
        errors: err.errors
      });
    }

    // ── 8. Unexpected errors → 500 ────────────────────────────────────────────
    console.error(JSON.stringify({
      level: 'error',
      handler: 'createProductHandler',
      event: 'unexpected_error',
      code: (err && err.code) || 'UNKNOWN_ERROR',
      requestId
    }));

    return response(500, {
      error: true,
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred. Please try again later.'
    });
  }
}

module.exports = { handler, generateProductId };
