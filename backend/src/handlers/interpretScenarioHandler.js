/**
 * interpretScenarioHandler — AWS Lambda handler
 *
 * Receives a natural language query, uses Amazon Bedrock to interpret it into
 * a structured scenario intent, then executes the matching calculation via
 * calculateMarginHandler logic and optionally enriches the response with a
 * Bedrock-generated explanation.
 *
 * Flow:
 *   1. Parse and validate the incoming query
 *   2. Call bedrockClient.interpretQuery to extract intent + parameters
 *   3. If Bedrock is unavailable → 503
 *   4. If clarification is needed (low confidence / unknown intent) → 200 with clarification
 *   5. Validate extracted parameters against business rules
 *   6. Invoke calculateMarginHandler internally with the extracted parameters
 *   7. Optionally call bedrockClient.explainResult to add a human-friendly explanation
 *   8. Return the full response: interpretation + result + explanation
 *
 * Response codes:
 *   200 – Success (may include clarificationNeeded: true)
 *   400 – Missing or invalid query text
 *   503 – Bedrock service unavailable
 *
 * Requirements: RF-04, Req-4, Req-15
 */

'use strict';

const { initializeBedrockClient, interpretQuery, explainResult } = require('../lib/bedrockClient');
const { createDynamoDBClient } = require('../lib/dynamodbClient');
const { handler: calculateMargin } = require('./calculateMarginHandler');
const {
  ALLOWED_INTENTS,
  BEDROCK_CONFIDENCE_THRESHOLD,
  DEMO_PRODUCTS
} = require('../config/constants');

// ── Helpers ─────────────────────────────────────────────────────────────────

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
 * Parse the event body, returning either { query, context } or { error, code }.
 *
 * @param {object} event
 * @returns {{ query?: string, context?: string, error?: string, code?: string }}
 */
function parseBody(event) {
  if (!event.body) {
    return { error: 'Request body is required', code: 'MISSING_BODY' };
  }

  let body;
  try {
    body = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
  } catch {
    return { error: 'Request body must be valid JSON', code: 'INVALID_JSON' };
  }

  if (!body.query || typeof body.query !== 'string' || body.query.trim() === '') {
    return {
      error: 'query is required and must be a non-empty string',
      code: 'MISSING_QUERY'
    };
  }

  return {
    query: body.query.trim(),
    context: typeof body.context === 'string' ? body.context.trim() : ''
  };
}

/**
 * Validate the parameters extracted by Bedrock against business rules.
 *
 * @param {object} extracted - extractedParameters from interpretQuery response
 * @returns {{ valid: boolean, errors: string[] }}
 */
function validateExtractedParameters(extracted) {
  const errors = [];

  if (extracted.discountPercent !== undefined) {
    const v = extracted.discountPercent;
    if (typeof v !== 'number' || v < 0 || v > 100) {
      errors.push('discountPercent must be a number between 0 and 100');
    }
  }

  if (extracted.commissionPercent !== undefined) {
    const v = extracted.commissionPercent;
    if (typeof v !== 'number' || v < 0 || v > 100) {
      errors.push('commissionPercent must be a number between 0 and 100');
    }
  }

  if (extracted.targetMarginPercent !== undefined) {
    const v = extracted.targetMarginPercent;
    if (typeof v !== 'number' || v < 0 || v > 100) {
      errors.push('targetMarginPercent must be a number between 0 and 100');
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Map a Bedrock intent to the promotionType expected by calculateMarginHandler.
 *
 * @param {string} intent
 * @param {object} extracted - extractedParameters
 * @returns {string|null} promotionType or null for base calculation
 */
function mapIntentToPromotionType(intent, extracted) {
  switch (intent) {
    case 'simulate_discount':
      return 'simple_discount';
    case 'simulate_promotion_2x1':
      return '2x1';
    case 'find_target_price':
      return 'target_margin';
    case 'simulate_commission_change':
      // commission_change is handled by calculateMargin via the commissionPercent field
      return null;
    case 'simulate_combo':
      return 'simple_discount'; // fall back to discount for now; combo handled by simulatePromotion
    default:
      return null;
  }
}

/**
 * Build the event body for calculateMarginHandler from the interpretation result.
 *
 * @param {object} interpretation - interpretQuery response
 * @returns {object} body suitable for calculateMarginHandler
 */
function buildCalculateMarginBody(interpretation) {
  const { intent, extractedParameters: p } = interpretation;
  const promotionType = mapIntentToPromotionType(intent, p);

  const body = {
    productId: p.productId
  };

  if (promotionType) {
    body.promotionType = promotionType;
  }

  if (p.discountPercent !== undefined) {
    body.discountPercent = p.discountPercent;
  }

  if (p.targetMarginPercent !== undefined) {
    body.targetMarginPercent = p.targetMarginPercent;
  }

  if (p.commissionPercent !== undefined) {
    body.commissionPercent = p.commissionPercent;
  }

  if (p.quantity !== undefined) {
    body.quantity = p.quantity;
  }

  return body;
}

/**
 * Fetch the product list to include in clarification responses.
 * Falls back to DEMO_PRODUCTS if DynamoDB is unavailable.
 *
 * @param {string} requestId
 * @returns {Promise<object[]>}
 */
async function fetchProductListForClarification(requestId) {
  try {
    const dbClient = createDynamoDBClient();
    return await dbClient.listProducts('all');
  } catch (err) {
    console.warn(JSON.stringify({
      level: 'warn',
      handler: 'interpretScenarioHandler',
      event: 'dynamodb_fallback',
      message: 'Using demo products for clarification (DynamoDB unavailable)',
      requestId
    }));
    return DEMO_PRODUCTS;
  }
}

// ── Handler ──────────────────────────────────────────────────────────────────

/**
 * Lambda handler — interpret a natural language scenario and calculate results.
 *
 * @param {object} event   - API Gateway proxy event
 * @param {object} context - Lambda context
 * @returns {Promise<object>} Lambda proxy response
 */
async function handler(event, context) {
  const requestId = (context && context.awsRequestId) || 'local';

  console.log(JSON.stringify({
    level: 'info',
    handler: 'interpretScenarioHandler',
    event: 'request_received',
    requestId
  }));

  // ── 1. Parse and validate the request body ────────────────────────────────
  const parsed = parseBody(event);
  if (parsed.error) {
    return response(400, {
      error: true,
      code: parsed.code,
      message: parsed.error
    });
  }

  const { query, context: queryContext } = parsed;

  // ── 2. Load config ────────────────────────────────────────────────────────
  let config = {};
  try {
    const { getConfig } = require('../config/env');
    config = getConfig();
  } catch {
    // Fall back to defaults if env is not fully configured (e.g., local testing)
  }

  // ── 3. Initialize Bedrock client ──────────────────────────────────────────
  let bedrockClient;
  try {
    bedrockClient = initializeBedrockClient(config);
  } catch (err) {
    console.error(JSON.stringify({
      level: 'error',
      handler: 'interpretScenarioHandler',
      event: 'bedrock_init_failed',
      code: (err && err.code) || 'BEDROCK_INIT_ERROR',
      requestId
    }));

    return response(503, {
      error: true,
      code: 'BEDROCK_UNAVAILABLE',
      message: 'Bedrock service unavailable; please use the form-based scenario interface'
    });
  }

  // ── 4. Call interpretQuery ────────────────────────────────────────────────
  let interpretation;
  try {
    interpretation = await interpretQuery(bedrockClient, query, {
      context: queryContext,
      requestId,
      config
    });
  } catch (err) {
    const isServiceError =
      err.statusCode === 503 ||
      err.code === 'SERVICE_UNAVAILABLE' ||
      err.code === 'THROTTLED' ||
      err.code === 'BEDROCK_ERROR';

    console.error(JSON.stringify({
      level: 'error',
      handler: 'interpretScenarioHandler',
      event: 'interpret_query_failed',
      code: (err && err.code) || 'INTERPRET_ERROR',
      requestId
    }));

    if (isServiceError) {
      return response(503, {
        error: true,
        code: 'BEDROCK_UNAVAILABLE',
        message: 'Bedrock service unavailable; please use the form-based scenario interface'
      });
    }

    return response(503, {
      error: true,
      code: 'BEDROCK_UNAVAILABLE',
      message: 'Bedrock service unavailable; please use the form-based scenario interface'
    });
  }

  // ── 5. Check confidence and intent validity ───────────────────────────────
  const intentAllowed = ALLOWED_INTENTS.includes(interpretation.intent);
  const confidenceSufficient = interpretation.confidence >= BEDROCK_CONFIDENCE_THRESHOLD;
  const needsClarification =
    interpretation.clarificationNeeded === true ||
    !confidenceSufficient ||
    !intentAllowed;

  if (needsClarification) {
    const products = await fetchProductListForClarification(requestId);

    console.log(JSON.stringify({
      level: 'info',
      handler: 'interpretScenarioHandler',
      event: 'clarification_needed',
      intentAllowed,
      confidenceSufficient,
      requestId
    }));

    return response(200, {
      interpretation: {
        intent: interpretation.intent,
        extractedParameters: interpretation.extractedParameters || {},
        confidence: interpretation.confidence,
        clarificationNeeded: true,
        clarificationPrompts: interpretation.clarificationPrompts || [
          'Please specify the product you want to simulate.',
          'Please specify the type of promotion (e.g., discount percentage, 2x1).'
        ]
      },
      availableProducts: products.map(p => ({ productId: p.productId, name: p.name }))
    });
  }

  // ── 6. Validate extracted parameters ─────────────────────────────────────
  const { valid, errors: paramErrors } = validateExtractedParameters(
    interpretation.extractedParameters || {}
  );

  if (!valid) {
    return response(400, {
      error: true,
      code: 'INVALID_EXTRACTED_PARAMETERS',
      message: 'Extracted parameters failed business rule validation',
      errors: paramErrors
    });
  }

  // ── 7. Run the margin calculation ─────────────────────────────────────────
  const calcBody = buildCalculateMarginBody(interpretation);
  const calcEvent = {
    body: JSON.stringify(calcBody)
  };
  const calcContext = { awsRequestId: requestId };

  let calcResponse;
  try {
    calcResponse = await calculateMargin(calcEvent, calcContext);
  } catch (err) {
    console.error(JSON.stringify({
      level: 'error',
      handler: 'interpretScenarioHandler',
      event: 'calculation_failed',
      code: 'CALCULATION_ERROR',
      requestId
    }));

    return response(500, {
      error: true,
      code: 'CALCULATION_ERROR',
      message: 'An error occurred during calculation. Please try again later.'
    });
  }

  // Surface calculation errors (non-200 responses) to the caller
  if (calcResponse.statusCode !== 200) {
    return calcResponse;
  }

  const result = JSON.parse(calcResponse.body);

  // ── 8. Optionally add Bedrock explanation ─────────────────────────────────
  let explanation = null;
  try {
    explanation = await explainResult(bedrockClient, result, {
      requestId,
      config
    });
  } catch (err) {
    // Explanation is optional — log the failure but do not fail the request
    console.warn(JSON.stringify({
      level: 'warn',
      handler: 'interpretScenarioHandler',
      event: 'explain_result_failed',
      code: (err && err.code) || 'EXPLAIN_ERROR',
      message: 'Result explanation unavailable; returning result without explanation',
      requestId
    }));
  }

  // ── 9. Return full response ───────────────────────────────────────────────
  console.log(JSON.stringify({
    level: 'info',
    handler: 'interpretScenarioHandler',
    event: 'request_complete',
    intent: interpretation.intent,
    hasExplanation: explanation !== null,
    requestId
  }));

  const responseBody = {
    interpretation: {
      intent: interpretation.intent,
      extractedParameters: interpretation.extractedParameters,
      confidence: interpretation.confidence,
      clarificationNeeded: false
    },
    result
  };

  if (explanation) {
    responseBody.explanation = explanation;
  }

  return response(200, responseBody);
}

module.exports = { handler, parseBody, validateExtractedParameters, buildCalculateMarginBody };
