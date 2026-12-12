/**
 * simulatePromotionHandler — AWS Lambda handler
 *
 * Handles complex promotion scenarios that require multiple products or
 * special promotion mechanics (2x1, combos, commission changes).
 *
 * Supported scenarios:
 *   2x1              – two units delivered for the price of one
 *   combo            – bundled products with optional discount
 *   commission_change – recalculate with modified commission rates
 *
 * Response codes:
 *   200 – Calculation completed; body is a Result_Contract
 *   400 – Validation failure (field-level errors included)
 *   404 – Product not found in DynamoDB
 *   503 – Service unavailable (DynamoDB timeout)
 *   500 – Unexpected server error
 *
 * Requirements: RF-06, RF-07, Req-6, Req-7, Req-14 AC-2
 */

'use strict';

const { createDynamoDBClient } = require('../lib/dynamodbClient');
const { calculateMarginForProduct } = require('../lib/pricingEngine');
const {
  simulate2x1Promotion,
  simulateCombo
} = require('../lib/formulas');
const {
  validateQuantity,
  validateDiscount,
  validateCommissionPercent
} = require('../lib/validation');
const { classifyRentability } = require('../lib/rentabilityClassifier');
const { createResultContract } = require('../lib/formatters');
const Decimal = require('decimal.js');
const { DEFAULT_RENTABILITY_THRESHOLDS } = require('../config/constants');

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

  if (!body.promotionType || typeof body.promotionType !== 'string') {
    return {
      error: 'promotionType is required',
      code: 'VALIDATION_ERROR',
      errors: { promotionType: 'promotionType is required and must be a string (2x1, combo, or commission_change)' }
    };
  }

  return { parsed: body };
}

/**
 * Validate 2x1 promotion request body.
 *
 * Required fields: productId
 * Optional fields: none
 *
 * Returns null on success or an errors object on failure.
 *
 * @param {object} body
 * @returns {object|null} errors map or null
 */
function validate2x1Input(body) {
  const errors = {};

  if (!body.productId || typeof body.productId !== 'string') {
    errors.productId = 'productId is required and must be a string';
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

/**
 * Validate combo promotion request body.
 *
 * Required fields: productIds (array), quantities (array)
 * Optional fields: comboDiscountPercent
 *
 * Returns null on success or an errors object on failure.
 *
 * @param {object} body
 * @returns {object|null} errors map or null
 */
function validateComboInput(body) {
  const errors = {};

  // Validate productIds
  if (!Array.isArray(body.productIds)) {
    errors.productIds = 'productIds is required and must be an array';
  } else if (body.productIds.length === 0) {
    errors.productIds = 'productIds array must contain at least one product';
  } else {
    // Check each productId is a string
    for (let i = 0; i < body.productIds.length; i++) {
      if (typeof body.productIds[i] !== 'string') {
        errors.productIds = `productIds[${i}] must be a string`;
        break;
      }
    }
  }

  // Validate quantities
  if (!Array.isArray(body.quantities)) {
    errors.quantities = 'quantities is required and must be an array';
  } else if (body.quantities.length === 0) {
    errors.quantities = 'quantities array must contain at least one value';
  } else if (body.quantities.length !== body.productIds?.length) {
    errors.quantities = 'quantities array must match productIds array length';
  } else {
    // Check each quantity
    for (let i = 0; i < body.quantities.length; i++) {
      const qv = validateQuantity(body.quantities[i]);
      if (!qv.valid) {
        errors.quantities = `quantities[${i}]: ${qv.error}`;
        break;
      }
    }
  }

  // Validate comboDiscountPercent if provided
  if (body.comboDiscountPercent !== undefined && body.comboDiscountPercent !== null) {
    const dv = validateDiscount(body.comboDiscountPercent);
    if (!dv.valid) {
      errors.comboDiscountPercent = dv.error;
    }
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

/**
 * Validate commission change request body.
 *
 * Required fields: productId, newCommissionPercent OR newCommissionFixed
 * Optional fields: commissionType (defaults to inferring from provided field)
 *
 * Returns null on success or an errors object on failure.
 *
 * @param {object} body
 * @returns {object|null} errors map or null
 */
function validateCommissionChangeInput(body) {
  const errors = {};

  if (!body.productId || typeof body.productId !== 'string') {
    errors.productId = 'productId is required and must be a string';
  }

  const hasPercent = body.newCommissionPercent !== undefined && body.newCommissionPercent !== null;
  const hasFixed = body.newCommissionFixed !== undefined && body.newCommissionFixed !== null;

  if (!hasPercent && !hasFixed) {
    errors.commission = 'newCommissionPercent or newCommissionFixed is required';
    return errors;
  }

  if (hasPercent) {
    const cv = validateCommissionPercent(body.newCommissionPercent);
    if (!cv.valid) {
      errors.newCommissionPercent = cv.error;
    }
  }

  if (hasFixed) {
    if (typeof body.newCommissionFixed !== 'number' || body.newCommissionFixed < 0) {
      errors.newCommissionFixed = 'newCommissionFixed must be a non-negative number';
    }
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

/**
 * Calculate scenario with modified commission rates.
 *
 * Creates a new Result_Contract with the modified commission applied.
 * Cost base remains unchanged; only commission is recalculated.
 *
 * @param {object} product - Product object
 * @param {number} newCommissionPercent - New commission percentage (0-100) or undefined
 * @param {number} newCommissionFixed - New fixed commission or undefined
 * @param {object} thresholds - Rentability thresholds
 * @returns {object} Result_Contract with commission change scenario
 * @throws {Error} If inputs are invalid
 *
 * Requirements: RF-06 (commission handling), Req-7 (promotion simulation)
 */
function simulateCommissionChange(product, newCommissionPercent, newCommissionFixed, thresholds) {
  // Calculate base scenario (current product state)
  const baseMetrics = calculateMarginForProduct(product);

  // Create modified product with new commission
  const modifiedProduct = {
    ...product,
    commissionPercent: newCommissionPercent !== undefined ? newCommissionPercent : product.commissionPercent,
    commissionFixed: newCommissionFixed !== undefined ? newCommissionFixed : product.commissionFixed
  };

  // Calculate scenario with modified commission
  const scenarioMetrics = calculateMarginForProduct(modifiedProduct);

  // Calculate deltas
  const profitDelta = scenarioMetrics.profit.minus(baseMetrics.profit);
  const marginDelta = scenarioMetrics.marginPercent.minus(baseMetrics.marginPercent);

  // Classify scenario
  const scenarioMarginNumber = scenarioMetrics.marginPercent.toNumber();
  const classification = classifyRentability(scenarioMarginNumber, thresholds);

  // Build Result_Contract
  const result = createResultContract(
    {
      price: product.price,
      cost: baseMetrics.costTotal,
      profit: baseMetrics.profit,
      marginPercent: baseMetrics.marginPercent,
      currency: product.currency || 'ARS'
    },
    {
      price: product.price,
      cost: scenarioMetrics.costTotal,
      profit: scenarioMetrics.profit,
      marginPercent: scenarioMetrics.marginPercent
    },
    {
      profitPerUnit: profitDelta,
      marginPoints: marginDelta
    },
    classification,
    thresholds
  );

  // Add commission change context
  result.additionalContext = {
    promotionType: 'commission_change',
    commissionChange: {
      baseCommissionPercent: product.commissionPercent,
      baseCommissionFixed: product.commissionFixed,
      newCommissionPercent: newCommissionPercent !== undefined ? newCommissionPercent : product.commissionPercent,
      newCommissionFixed: newCommissionFixed !== undefined ? newCommissionFixed : product.commissionFixed,
      commissionDelta: scenarioMetrics.commission.minus(baseMetrics.commission).toNumber()
    }
  };

  return result;
}

// ── Handler ────────────────────────────────────────────────────────────────

/**
 * Lambda handler — simulate complex promotion scenarios.
 *
 * @param {object} event   - API Gateway proxy event
 * @param {object} context - Lambda context
 * @returns {Promise<object>} Lambda proxy response
 */
async function handler(event, context) {
  const requestId = (context && context.awsRequestId) || 'local';

  console.log(JSON.stringify({
    level: 'info',
    handler: 'simulatePromotionHandler',
    event: 'request_received',
    requestId
  }));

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
  const promotionType = body.promotionType.toLowerCase();

  // ── 2. Load thresholds (from env or defaults) ─────────────────────────────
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

  // ── 3. Dispatch to promotion-specific handler ────────────────────────────

  if (promotionType === '2x1') {
    // ── 2x1 Promotion ─────────────────────────────────────────────────────
    const inputErrors = validate2x1Input(body);
    if (inputErrors) {
      console.log(JSON.stringify({
        level: 'info',
        handler: 'simulatePromotionHandler',
        event: 'validation_failed',
        promotionType: '2x1',
        requestId
      }));

      return response(400, {
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'Input validation failed',
        errors: inputErrors
      });
    }

    // Load product from DynamoDB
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

      console.error(JSON.stringify({
        level: 'error',
        handler: 'simulatePromotionHandler',
        event: 'dynamodb_error',
        promotionType: '2x1',
        code: (err && err.code) || 'UNKNOWN_ERROR',
        requestId
      }));

      return response(503, {
        error: true,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database temporarily unavailable. Please try again later.'
      });
    }

    // Calculate 2x1 scenario
    let result;
    try {
      result = simulate2x1Promotion(product, thresholds, classifyRentability);
    } catch (err) {
      console.error(JSON.stringify({
        level: 'error',
        handler: 'simulatePromotionHandler',
        event: 'calculation_error',
        promotionType: '2x1',
        code: 'CALCULATION_ERROR',
        requestId
      }));

      return response(500, {
        error: true,
        code: 'CALCULATION_ERROR',
        message: 'An error occurred during calculation. Please try again later.'
      });
    }

    console.log(JSON.stringify({
      level: 'info',
      handler: 'simulatePromotionHandler',
      event: 'calculation_complete',
      promotionType: '2x1',
      requestId
    }));

    return response(200, result);

  } else if (promotionType === 'combo') {
    // ── Combo Promotion ───────────────────────────────────────────────────
    const inputErrors = validateComboInput(body);
    if (inputErrors) {
      console.log(JSON.stringify({
        level: 'info',
        handler: 'simulatePromotionHandler',
        event: 'validation_failed',
        promotionType: 'combo',
        requestId
      }));

      return response(400, {
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'Input validation failed',
        errors: inputErrors
      });
    }

    // Load all products from DynamoDB
    let products = [];
    const dbClient = createDynamoDBClient();

    try {
      for (const productId of body.productIds) {
        try {
          const product = await dbClient.loadProduct(productId);
          products.push(product);
        } catch (err) {
          if (err && err.code === 'PRODUCT_NOT_FOUND') {
            console.log(JSON.stringify({
              level: 'info',
              handler: 'simulatePromotionHandler',
              event: 'product_not_found',
              promotionType: 'combo',
              productId,
              requestId
            }));

            return response(404, {
              error: true,
              code: 'PRODUCT_NOT_FOUND',
              message: `Product "${productId}" not found in catalog`
            });
          }

          throw err;
        }
      }
    } catch (err) {
      console.error(JSON.stringify({
        level: 'error',
        handler: 'simulatePromotionHandler',
        event: 'dynamodb_error',
        promotionType: 'combo',
        code: (err && err.code) || 'UNKNOWN_ERROR',
        requestId
      }));

      return response(503, {
        error: true,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database temporarily unavailable. Please try again later.'
      });
    }

    // Calculate combo scenario
    let result;
    try {
      const comboDiscountPercent = body.comboDiscountPercent || 0;
      result = simulateCombo(products, body.quantities, comboDiscountPercent, thresholds, classifyRentability);
    } catch (err) {
      console.error(JSON.stringify({
        level: 'error',
        handler: 'simulatePromotionHandler',
        event: 'calculation_error',
        promotionType: 'combo',
        code: 'CALCULATION_ERROR',
        requestId
      }));

      return response(500, {
        error: true,
        code: 'CALCULATION_ERROR',
        message: 'An error occurred during calculation. Please try again later.'
      });
    }

    console.log(JSON.stringify({
      level: 'info',
      handler: 'simulatePromotionHandler',
      event: 'calculation_complete',
      promotionType: 'combo',
      requestId
    }));

    return response(200, result);

  } else if (promotionType === 'commission_change') {
    // ── Commission Change ─────────────────────────────────────────────────
    const inputErrors = validateCommissionChangeInput(body);
    if (inputErrors) {
      console.log(JSON.stringify({
        level: 'info',
        handler: 'simulatePromotionHandler',
        event: 'validation_failed',
        promotionType: 'commission_change',
        requestId
      }));

      return response(400, {
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'Input validation failed',
        errors: inputErrors
      });
    }

    // Load product from DynamoDB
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

      console.error(JSON.stringify({
        level: 'error',
        handler: 'simulatePromotionHandler',
        event: 'dynamodb_error',
        promotionType: 'commission_change',
        code: (err && err.code) || 'UNKNOWN_ERROR',
        requestId
      }));

      return response(503, {
        error: true,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database temporarily unavailable. Please try again later.'
      });
    }

    // Calculate commission change scenario
    let result;
    try {
      result = simulateCommissionChange(
        product,
        body.newCommissionPercent,
        body.newCommissionFixed,
        thresholds
      );
    } catch (err) {
      console.error(JSON.stringify({
        level: 'error',
        handler: 'simulatePromotionHandler',
        event: 'calculation_error',
        promotionType: 'commission_change',
        code: 'CALCULATION_ERROR',
        requestId
      }));

      return response(500, {
        error: true,
        code: 'CALCULATION_ERROR',
        message: 'An error occurred during calculation. Please try again later.'
      });
    }

    console.log(JSON.stringify({
      level: 'info',
      handler: 'simulatePromotionHandler',
      event: 'calculation_complete',
      promotionType: 'commission_change',
      requestId
    }));

    return response(200, result);

  } else {
    // ── Unsupported promotion type ─────────────────────────────────────────
    return response(400, {
      error: true,
      code: 'UNSUPPORTED_PROMOTION_TYPE',
      message: `Promotion type "${promotionType}" is not supported. Supported types: 2x1, combo, commission_change`
    });
  }
}

module.exports = { handler };
