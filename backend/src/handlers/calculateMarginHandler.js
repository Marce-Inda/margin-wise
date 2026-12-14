/**
 * calculateMarginHandler — AWS Lambda handler
 *
 * Loads a product from DynamoDB, runs the requested margin or promotion
 * calculation, and returns a Result_Contract JSON.
 *
 * Supported promotionType values:
 *   simple_discount  – percentage discount applied to the sale price
 *   2x1              – two units delivered for the price of one
 *   target_margin    – inverse calculation: price required to hit a target margin
 *   (omitted / null) – defaults to simple_discount when discountPercent is supplied,
 *                      otherwise returns the base margin only
 *
 * Response codes:
 *   200 – Calculation completed; body is a Result_Contract
 *   400 – Validation failure (field-level errors included)
 *   404 – Product not found in DynamoDB
 *   500 – Unexpected server error
 *
 * Requirements: RF-02, RF-03, RF-05, Req-5 AC-3, Req-3 AC-4
 */

'use strict';

const { createDynamoDBClient } = require('../lib/dynamodbClient');
const { calculateMarginForProduct } = require('../lib/pricingEngine');
const {
  simulateDiscountScenario,
  simulate2x1Promotion,
  findTargetPrice
} = require('../lib/formulas');
const {
  validateDiscount,
  validateTargetMargin,
  validateQuantity,
  validatePromotionType
} = require('../lib/validation');
const { classifyRentability } = require('../lib/rentabilityClassifier');
const { createResultContract } = require('../lib/formatters');
const { DEFAULT_RENTABILITY_THRESHOLDS, ALLOWED_PROMOTION_TYPES } = require('../config/constants');
const { logError, logInfo, DynamoDBError } = require('../lib/errorHandler');

// ── Helpers ────────────────────────────────────────────────────────────────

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
 * Parse and validate the request body.
 *
 * Returns `{ parsed }` on success or `{ error, code, errors }` on failure.
 *
 * @param {object} event - Lambda event
 * @returns {{ parsed?: object, error?: string, code?: string, errors?: object }}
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

  if (!body.productId || typeof body.productId !== 'string') {
    return {
      error: 'productId is required',
      code: 'VALIDATION_ERROR',
      errors: { productId: 'productId is required and must be a string' }
    };
  }

  return { parsed: body };
}

/**
 * Validate the scenario-specific fields in the request body.
 *
 * Returns `null` on success or an errors object on failure.
 *
 * @param {object} body
 * @returns {object|null} errors map or null
 */
function validateScenarioInputs(body) {
  const errors = {};

  // Validate promotionType when explicitly provided
  if (body.promotionType !== undefined && body.promotionType !== null) {
    const pt = validatePromotionType(body.promotionType);
    if (!pt.valid) {
      errors.promotionType = pt.error;
    }
  }

  // Validate discountPercent when present
  if (body.discountPercent !== undefined && body.discountPercent !== null) {
    const dv = validateDiscount(body.discountPercent);
    if (!dv.valid) {
      errors.discountPercent = dv.error;
    }
  }

  // Validate targetMarginPercent when present
  if (body.targetMarginPercent !== undefined && body.targetMarginPercent !== null) {
    const tm = validateTargetMargin(body.targetMarginPercent);
    if (!tm.valid) {
      errors.targetMarginPercent = tm.error;
    }
  }

  // Validate quantity when present
  if (body.quantity !== undefined && body.quantity !== null) {
    const qv = validateQuantity(body.quantity);
    if (!qv.valid) {
      errors.quantity = qv.error;
    }
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

/**
 * Resolve the effective promotion type from the request body.
 *
 * Rules:
 *  - If promotionType is explicitly set (and valid), use it.
 *  - If promotionType is absent/null but discountPercent is present, default to simple_discount.
 *  - Otherwise return null (base margin only).
 *
 * @param {object} body
 * @returns {string|null}
 */
function resolvePromotionType(body) {
  if (body.promotionType) {
    return body.promotionType;
  }

  if (body.discountPercent !== undefined && body.discountPercent !== null) {
    return 'simple_discount';
  }

  return null;
}

/**
 * Build a base-only Result_Contract (no scenario) when no promotion is requested.
 *
 * @param {object} product
 * @param {object} thresholds
 * @returns {object} Result_Contract with identical base and scenario
 */
function buildBaseOnlyResult(product, thresholds) {
  const metrics = calculateMarginForProduct(product);
  const marginNumber = metrics.marginPercent.toNumber();
  const classification = classifyRentability(marginNumber, thresholds);

  return createResultContract(
    {
      price: product.price,
      cost: metrics.costTotal,
      profit: metrics.profit,
      marginPercent: metrics.marginPercent,
      currency: product.currency || 'ARS'
    },
    {
      price: product.price,
      cost: metrics.costTotal,
      profit: metrics.profit,
      marginPercent: metrics.marginPercent
    },
    { profitPerUnit: 0, marginPoints: 0 },
    classification,
    thresholds
  );
}

// ── Comparison mode ────────────────────────────────────────────────────────

/**
 * Run the calculation pipeline for a single scenario object merged with base fields.
 *
 * @param {object} scenarioBody - Merged body ({ productId, quantity?, ...scenarioFields })
 * @param {object} product      - Already-loaded product record
 * @param {object} thresholds   - Rentability thresholds
 * @returns {object} Result_Contract
 * @throws {Error} propagated from formula functions
 */
function runSingleScenario(scenarioBody, product, thresholds) {
  const promotionType = resolvePromotionType(scenarioBody);

  if (promotionType === null) {
    return buildBaseOnlyResult(product, thresholds);
  }

  if (promotionType === 'simple_discount') {
    const discountPercent = scenarioBody.discountPercent !== undefined ? scenarioBody.discountPercent : 0;
    return simulateDiscountScenario(product, discountPercent, thresholds, classifyRentability);
  }

  if (promotionType === '2x1') {
    return simulate2x1Promotion(product, thresholds, classifyRentability);
  }

  if (promotionType === 'target_margin') {
    return findTargetPrice(product, scenarioBody.targetMarginPercent, thresholds, classifyRentability);
  }

  throw Object.assign(new Error(`Unsupported promotion type: ${promotionType}`), {
    code: 'UNSUPPORTED_PROMOTION_TYPE'
  });
}

// ── Handler ────────────────────────────────────────────────────────────────

/**
 * Lambda handler — calculate product margin and optional scenario.
 *
 * @param {object} event   - API Gateway proxy event
 * @param {object} context - Lambda context
 * @returns {Promise<object>} Lambda proxy response
 */
async function handler(event, context) {
  const requestId = (context && context.awsRequestId) || 'local';

  logInfo('calculateMarginHandler', 'request_received', requestId);

  // ── 1. Parse body ─────────────────────────────────────────────────────────
  const parsed = parseBody(event);
  if (parsed.error) {
    return response(400, {
      error: true,
      code: parsed.code,
      message: parsed.error,
      ...(parsed.errors && { errors: parsed.errors })
    });
  }

  const body = parsed.parsed;

  // ── 2. Validate scenario-specific inputs ──────────────────────────────────
  const inputErrors = validateScenarioInputs(body);
  if (inputErrors) {
    logInfo('calculateMarginHandler', 'validation_failed', requestId);

    return response(400, {
      error: true,
      code: 'VALIDATION_ERROR',
      message: 'Input validation failed',
      errors: inputErrors
    });
  }

  // ── 3. Load product from DynamoDB ─────────────────────────────────────────
  let product;
  try {
    const dbClient = createDynamoDBClient();
    product = await dbClient.loadProduct(body.productId);
  } catch (err) {
    if (err && err.code === 'PRODUCT_NOT_FOUND') {
      return response(404, {
        error: true,
        code: 'PRODUCT_NOT_FOUND',
        message: err.message || `Product "${body.productId}" not found`
      });
    }

    // DynamoDBError instances (service unavailable, capacity, timeouts) → 503
    if (err instanceof DynamoDBError || (err && (err.name === 'DynamoDBError' || err.code === 'DYNAMODB_ERROR' || err.code === 'DYNAMODB_UNAVAILABLE'))) {
      logError(err, 'calculateMarginHandler', requestId, 'dynamodb_error');
      return response(503, {
        error: true,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database temporarily unavailable. Please try again later.'
      });
    }

    logError(err, 'calculateMarginHandler', requestId, 'dynamodb_error');

    return response(500, {
      error: true,
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred. Please try again later.'
    });
  }

  // ── 4. Load thresholds (from env or defaults) ─────────────────────────────
  let thresholds = DEFAULT_RENTABILITY_THRESHOLDS;
  try {
    const { getConfig } = require('../config/env');
    const cfg = getConfig();
    thresholds = {
      safe: cfg.rentabilityThresholdSafe,
      caution: cfg.rentabilityThresholdCaution
    };
  } catch {
    // Fall back to defaults if env is not configured (e.g., local testing)
  }

  // ── 5a. Comparison mode — activated only when scenarios array is present ──
  if (Array.isArray(body.scenarios) && body.scenarios.length > 0) {
    const results = [];

    for (let i = 0; i < body.scenarios.length; i++) {
      const scenarioOverride = body.scenarios[i];

      // Build a merged body for this scenario: base fields + scenario-specific fields
      const scenarioBody = {
        productId: body.productId,
        ...(body.quantity !== undefined && { quantity: body.quantity }),
        ...scenarioOverride
      };

      // Validate the scenario's own inputs
      const scenarioErrors = validateScenarioInputs(scenarioBody);
      if (scenarioErrors) {
        logInfo('calculateMarginHandler', 'comparison_scenario_validation_failed', requestId, { index: i });
        return response(400, {
          error: true,
          code: 'VALIDATION_ERROR',
          message: `Scenario ${i} failed validation`,
          scenarioIndex: i,
          errors: scenarioErrors
        });
      }

      // Reject combo for the same reason as single-scenario path
      if (scenarioBody.promotionType === 'combo') {
        return response(400, {
          error: true,
          code: 'UNSUPPORTED_PROMOTION_TYPE',
          message: `Scenario ${i}: promotion type "combo" is not supported by this endpoint. Use /simulate for combo promotions.`,
          scenarioIndex: i
        });
      }

      try {
        const result = runSingleScenario(scenarioBody, product, thresholds);
        results.push(result);
      } catch (err) {
        logError(err, 'calculateMarginHandler', requestId, `comparison_scenario_${i}_error`);
        return response(400, {
          error: true,
          code: 'CALCULATION_ERROR',
          message: `Scenario ${i} calculation failed: ${err.message || 'unexpected error'}`,
          scenarioIndex: i
        });
      }
    }

    logInfo('calculateMarginHandler', 'comparison_complete', requestId, {
      scenarioCount: results.length
    });

    return response(200, { scenarios: results });
  }

  // ── 5b. Single-scenario path (unchanged) ─────────────────────────────────
  const promotionType = resolvePromotionType(body);

  let result;
  try {
    if (promotionType === null) {
      // No scenario requested — return current margin only
      result = buildBaseOnlyResult(product, thresholds);

    } else if (promotionType === 'simple_discount') {
      const discountPercent = body.discountPercent !== undefined ? body.discountPercent : 0;
      result = simulateDiscountScenario(product, discountPercent, thresholds, classifyRentability);

    } else if (promotionType === '2x1') {
      result = simulate2x1Promotion(product, thresholds, classifyRentability);

    } else if (promotionType === 'target_margin') {
      if (body.targetMarginPercent === undefined || body.targetMarginPercent === null) {
        return response(400, {
          error: true,
          code: 'VALIDATION_ERROR',
          message: 'Input validation failed',
          errors: { targetMarginPercent: 'targetMarginPercent is required for target_margin promotion type' }
        });
      }
      result = findTargetPrice(product, body.targetMarginPercent, thresholds, classifyRentability);

    } else {
      // promotionType value not handled by this handler (e.g. 'combo' — handled by simulatePromotionHandler)
      return response(400, {
        error: true,
        code: 'UNSUPPORTED_PROMOTION_TYPE',
        message: `Promotion type "${promotionType}" is not supported by this endpoint. Use /simulate for combo promotions.`
      });
    }

  } catch (err) {
    logError(err, 'calculateMarginHandler', requestId, 'calculation_error');

    return response(500, {
      error: true,
      code: 'CALCULATION_ERROR',
      message: 'An error occurred during calculation. Please try again later.'
    });
  }

  // ── 6. Return result ──────────────────────────────────────────────────────
  logInfo('calculateMarginHandler', 'calculation_complete', requestId, {
    promotionType: promotionType || 'base_only'
  });

  return response(200, result);
}

module.exports = { handler };
