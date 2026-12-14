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
 *   4. Terminal intents (out_of_scope, help) → 200 with static message
 *   5. Confidence routing:
 *      a. missingFields non-empty → 200 clarification
 *      b. productId not in catalog → 200 clarification
 *      c. confidence < 0.80 → 200 clarification
 *      d. confidence [0.80, 0.90) → 200 requiresConfirmation
 *      e. confidence ≥ 0.90 → proceed to calculation
 *   6. Validate extracted parameters against business rules
 *   7. Invoke calculateMarginHandler internally with the extracted parameters
 *   8. Optionally call bedrockClient.explainResult to add a human-friendly explanation
 *   9. Return the full response: interpretation + result + explanation
 *
 * Response codes:
 *   200 – Success (may include clarificationNeeded/requiresConfirmation)
 *   400 – Missing or invalid query text, or invalid extracted parameters
 *   503 – Bedrock service unavailable
 *
 * Requirements: RF-04, Req-4, Req-15, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6
 */

'use strict';

const { initializeBedrockClient, interpretQuery, explainResult, explainComparison } = require('../lib/bedrockClient');
const { createDynamoDBClient } = require('../lib/dynamodbClient');
const { handler: calculateMargin } = require('./calculateMarginHandler');
const {
  ALLOWED_INTENTS,
  BEDROCK_CONFIDENCE_THRESHOLD,
  DEMO_PRODUCTS
} = require('../config/constants');
const { logError, logWarn, logInfo } = require('../lib/errorHandler');

// ── Confidence thresholds ────────────────────────────────────────────────────

/**
 * Confidence bands for routing decisions.
 * ≥ HIGH  → execute calculation directly
 * ≥ LOW   → ask user to confirm extracted parameters
 * < LOW   → ask user for clarification
 */
const CONFIDENCE_HIGH = 0.90;
const CONFIDENCE_LOW = 0.80;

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
 * Parse the event body, returning either { query, context, previousScenario }
 * or { error, code }.
 *
 * @param {object} event
 * @returns {{ query?: string, context?: string, previousScenario?: object|null, error?: string, code?: string }}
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

  // Task 5.1: Accept previousScenario from the request body
  const previousScenario =
    body.previousScenario && typeof body.previousScenario === 'object' && !Array.isArray(body.previousScenario)
      ? body.previousScenario
      : null;

  return {
    query: body.query.trim(),
    context: typeof body.context === 'string' ? body.context.trim() : '',
    previousScenario
  };
}

/**
 * Validate the parameters extracted by Bedrock against business rules.
 * Accepts the flat v2 InterpretResult (top-level fields) or a legacy
 * extractedParameters object — both shapes are tolerated here.
 *
 * @param {object} params - Flat parameter object (productId, discountPercent, etc.)
 * @returns {{ valid: boolean, errors: string[] }}
 */
function validateExtractedParameters(params) {
  const errors = [];

  if (params.discountPercent !== undefined && params.discountPercent !== null) {
    const v = params.discountPercent;
    if (typeof v !== 'number' || v < 0 || v > 100) {
      errors.push('discountPercent must be a number between 0 and 100');
    }
  }

  if (params.commissionPercent !== undefined && params.commissionPercent !== null) {
    const v = params.commissionPercent;
    if (typeof v !== 'number' || v < 0 || v > 100) {
      errors.push('commissionPercent must be a number between 0 and 100');
    }
  }

  if (params.targetMarginPercent !== undefined && params.targetMarginPercent !== null) {
    const v = params.targetMarginPercent;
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
 * @returns {string|null} promotionType or null for base calculation
 */
function mapIntentToPromotionType(intent) {
  switch (intent) {
    case 'simulate_discount':
      return 'simple_discount';
    case 'simulate_two_for_one':
    case 'simulate_promotion_2x1':
      return '2x1';
    case 'find_target_price':
    case 'calculate_target_price':
      return 'target_margin';
    case 'simulate_commission_change':
      return null;
    case 'simulate_combo':
      return 'simple_discount';
    default:
      return null;
  }
}

/**
 * Build the event body for calculateMarginHandler from the flat v2 InterpretResult.
 *
 * The v2 schema stores productId, discountPercent, quantity, etc. at the top level
 * of the InterpretResult object (not nested under extractedParameters).
 *
 * @param {object} interpretation - InterpretResult (v2 flat schema)
 * @returns {object} body suitable for calculateMarginHandler
 */
function buildCalculateMarginBody(interpretation) {
  // Support both v2 flat schema (top-level fields) and legacy v1 nested schema.
  const p = interpretation.extractedParameters || interpretation;
  const intent = interpretation.intent;
  const promotionType = mapIntentToPromotionType(intent);

  const body = {
    productId: p.productId
  };

  if (promotionType) {
    body.promotionType = promotionType;
  }

  if (p.discountPercent !== undefined && p.discountPercent !== null) {
    body.discountPercent = p.discountPercent;
  }

  if (p.targetMarginPercent !== undefined && p.targetMarginPercent !== null) {
    body.targetMarginPercent = p.targetMarginPercent;
  }

  if (p.commissionPercent !== undefined && p.commissionPercent !== null) {
    body.commissionPercent = p.commissionPercent;
  }

  if (p.quantity !== undefined && p.quantity !== null) {
    body.quantity = p.quantity;
  }

  return body;
}

/**
 * Build a human-readable clarification question from a list of missing field names.
 *
 * @param {string[]} missingFields
 * @returns {string}
 */
function buildClarificationQuestion(missingFields) {
  if (!missingFields || missingFields.length === 0) {
    return 'Por favor, aclará tu consulta. ¿Qué producto y qué tipo de promoción querés simular?';
  }
  return `Para continuar necesito: ${missingFields.join(', ')}. ¿Podés especificarlo?`;
}

/**
 * Fetch the product list to check catalog membership or use in clarification responses.
 * Falls back to DEMO_PRODUCTS if DynamoDB is unavailable.
 *
 * @param {string} requestId
 * @returns {Promise<object[]>}
 */
async function fetchProductList(requestId) {
  try {
    const dbClient = createDynamoDBClient();
    return await dbClient.listProducts('all');
  } catch (err) {
    logWarn('interpretScenarioHandler', 'dynamodb_fallback', requestId, 'DYNAMODB_UNAVAILABLE');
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

  logInfo('interpretScenarioHandler', 'request_received', requestId);

  // ── 1. Parse and validate the request body ────────────────────────────────
  const parsed = parseBody(event);
  if (parsed.error) {
    return response(400, {
      error: true,
      code: parsed.code,
      message: parsed.error
    });
  }

  // Task 5.1: previousScenario extracted alongside query and context
  const { query, context: queryContext, previousScenario } = parsed;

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
    logError(err, 'interpretScenarioHandler', requestId, 'bedrock_init_failed');

    return response(503, {
      error: true,
      code: 'BEDROCK_UNAVAILABLE',
      message: 'Bedrock service unavailable; please use the form-based scenario interface',
      fallbackAvailable: true
    });
  }

  // ── 4. Call interpretQuery ────────────────────────────────────────────────
  let interpretation;
  try {
    // Task 5.1: forward previousScenario to interpretQuery
    interpretation = await interpretQuery(bedrockClient, query, {
      context: queryContext,
      previousScenario: previousScenario || null,
      requestId,
      config
    });
  } catch (err) {
    const isServiceError =
      err.statusCode === 503 ||
      err.code === 'SERVICE_UNAVAILABLE' ||
      err.code === 'THROTTLED' ||
      err.code === 'BEDROCK_ERROR';

    logError(err, 'interpretScenarioHandler', requestId, 'interpret_query_failed');

    if (isServiceError) {
      return response(503, {
        error: true,
        code: 'BEDROCK_UNAVAILABLE',
        message: 'Bedrock service unavailable; please use the form-based scenario interface',
        fallbackAvailable: true
      });
    }

    return response(503, {
      error: true,
      code: 'BEDROCK_UNAVAILABLE',
      message: 'Bedrock service unavailable; please use the form-based scenario interface',
      fallbackAvailable: true
    });
  }

  // ── 5. Handle terminal intents that need no calculation ──────────────────
  if (interpretation.intent === 'out_of_scope') {
    logInfo('interpretScenarioHandler', 'out_of_scope', requestId);
    return response(200, {
      intent: 'out_of_scope',
      message:
        'MarginWise puede simular costos, precios, promociones y márgenes. No calcula impuestos ni predice ventas futuras.',
      fallbackAvailable: true
    });
  }

  if (interpretation.intent === 'help') {
    logInfo('interpretScenarioHandler', 'help', requestId);
    return response(200, {
      intent: 'help',
      message:
        'Podés preguntarme sobre descuentos, promociones 2x1, combos, precio objetivo y comparación de escenarios. Por ejemplo: \'¿Qué pasa si hago un 20% de descuento al café mediano?\'',
      fallbackAvailable: true
    });
  }

  // ── 6. Confidence routing (Task 5.2) ─────────────────────────────────────
  //
  // The v2 InterpretResult uses a flat schema: productId, discountPercent,
  // quantity, missingFields, confidence, and requiresConfirmation are all
  // top-level fields.
  //
  // Priority order (highest wins):
  //   1. missingFields non-empty → clarification regardless of confidence
  //   2. productId not in catalog → clarification
  //   3. confidence < 0.80 → clarification
  //   4. confidence [0.80, 0.90) → requiresConfirmation (no calculation yet)
  //   5. confidence ≥ 0.90 → execute calculation

  // ── 6a. missingFields check (overrides all confidence levels) ─────────────
  const missingFields = Array.isArray(interpretation.missingFields)
    ? interpretation.missingFields
    : [];

  if (missingFields.length > 0) {
    logInfo('interpretScenarioHandler', 'clarification_missing_fields', requestId, {
      missingFields
    });
    return response(200, {
      clarificationNeeded: true,
      clarificationQuestion: buildClarificationQuestion(missingFields),
      fallbackAvailable: true
    });
  }

  // ── 6b. productId not found in catalog ───────────────────────────────────
  // Fetch the product list once and re-use it for the clarification response
  // if needed further down.
  const products = await fetchProductList(requestId);

  const extractedProductId = interpretation.productId ||
    (interpretation.extractedParameters && interpretation.extractedParameters.productId);

  if (extractedProductId) {
    const productExists = products.some(p => p.productId === extractedProductId);
    if (!productExists) {
      logInfo('interpretScenarioHandler', 'clarification_product_not_found', requestId, {
        productId: extractedProductId
      });
      return response(200, {
        clarificationNeeded: true,
        clarificationQuestion:
          'Ese producto no está en el catálogo. ¿Cuál producto querías consultar?',
        availableProducts: products.map(p => ({ productId: p.productId, name: p.name })),
        fallbackAvailable: true
      });
    }
  }

  // ── 6c. confidence < 0.80 → clarification ────────────────────────────────
  const confidence = typeof interpretation.confidence === 'number' ? interpretation.confidence : 0;

  if (confidence < CONFIDENCE_LOW) {
    logInfo('interpretScenarioHandler', 'clarification_low_confidence', requestId, {
      confidence
    });
    return response(200, {
      clarificationNeeded: true,
      clarificationQuestion:
        'Por favor, aclará tu consulta. ¿Qué producto y qué tipo de promoción querés simular?',
      fallbackAvailable: true
    });
  }

  // ── 6d. confidence [0.80, 0.90) → requiresConfirmation ──────────────────
  if (confidence < CONFIDENCE_HIGH) {
    logInfo('interpretScenarioHandler', 'requires_confirmation', requestId, { confidence });

    // Collect the extracted parameters from either the flat v2 or legacy schema
    const ep = interpretation.extractedParameters || {};
    const parameters = {
      productId: interpretation.productId || ep.productId || null,
      discountPercent:
        interpretation.discountPercent !== undefined
          ? interpretation.discountPercent
          : ep.discountPercent !== undefined
            ? ep.discountPercent
            : null,
      quantity:
        interpretation.quantity !== undefined
          ? interpretation.quantity
          : ep.quantity !== undefined
            ? ep.quantity
            : null
    };

    return response(200, {
      requiresConfirmation: true,
      parameters,
      confirmationQuestion: '¿Querés confirmar estos parámetros?',
      fallbackAvailable: true
    });
  }

  // ── 6e. confidence ≥ 0.90 → proceed to calculation ───────────────────────
  logInfo('interpretScenarioHandler', 'routing_execute', requestId, { confidence });

  // ── 7a. compare_scenarios intent — comparison mode ───────────────────────
  if (interpretation.intent === 'compare_scenarios') {
    const scenariosInput = interpretation.scenarios;

    if (!Array.isArray(scenariosInput) || scenariosInput.length < 2) {
      return response(400, {
        error: true,
        code: 'INVALID_COMPARISON',
        message: 'compare_scenarios requires at least two scenarios in the scenarios array'
      });
    }

    // Build the comparison request body for calculateMarginHandler
    const comparisonBody = {
      productId: extractedProductId,
      ...(interpretation.quantity !== undefined && interpretation.quantity !== null && { quantity: interpretation.quantity }),
      scenarios: scenariosInput
    };

    const calcEvent = { body: JSON.stringify(comparisonBody) };
    const calcContext = { awsRequestId: requestId };

    let calcResponse;
    try {
      calcResponse = await calculateMargin(calcEvent, calcContext);
    } catch (err) {
      logError(err, 'interpretScenarioHandler', requestId, 'comparison_calculation_failed');
      return response(500, {
        error: true,
        code: 'CALCULATION_ERROR',
        message: 'An error occurred during comparison calculation. Please try again later.'
      });
    }

    if (calcResponse.statusCode !== 200) {
      return response(calcResponse.statusCode, JSON.parse(calcResponse.body));
    }

    const comparisonResult = JSON.parse(calcResponse.body); // { scenarios: [...] }

    // Call explainComparison — optional, failure is non-fatal
    let comparisonExplanation = null;
    try {
      comparisonExplanation = await explainComparison(bedrockClient, comparisonResult.scenarios, {
        requestId,
        config
      });
    } catch (err) {
      logWarn(
        'interpretScenarioHandler',
        'explain_comparison_failed',
        requestId,
        (err && err.code) || 'EXPLAIN_ERROR'
      );
      // Graceful degradation: return results without explanation
      comparisonExplanation = { explanation: null, recommendation: null, winner: null };
    }

    logInfo('interpretScenarioHandler', 'comparison_complete', requestId, {
      scenarioCount: comparisonResult.scenarios.length,
      hasExplanation: comparisonExplanation && comparisonExplanation.explanation !== null
    });

    return response(200, {
      intent: 'compare_scenarios',
      ...comparisonResult,
      ...comparisonExplanation
    });
  }

  // ── 7b. calculate_target_price intent ───────────────────────────────────
  if (interpretation.intent === 'calculate_target_price') {
    const targetMarginPercent =
      interpretation.targetMarginPercent !== undefined
        ? interpretation.targetMarginPercent
        : interpretation.extractedParameters && interpretation.extractedParameters.targetMarginPercent;

    if (targetMarginPercent === undefined || targetMarginPercent === null ||
        targetMarginPercent <= 0 || targetMarginPercent > 100) {
      return response(400, {
        error: true,
        code: 'INVALID_TARGET_MARGIN',
        message: 'targetMarginPercent must be a number between 1 and 100'
      });
    }

    const calcBody = {
      productId: extractedProductId,
      promotionType: 'target_margin',
      targetMarginPercent
    };

    const calcEvent = { body: JSON.stringify(calcBody) };
    const calcCtx = { awsRequestId: requestId };

    let targetCalcResponse;
    try {
      targetCalcResponse = await calculateMargin(calcEvent, calcCtx);
    } catch (err) {
      logError(err, 'interpretScenarioHandler', requestId, 'target_price_calculation_failed');
      return response(500, {
        error: true,
        code: 'CALCULATION_ERROR',
        message: 'An error occurred during target price calculation. Please try again later.'
      });
    }

    if (targetCalcResponse.statusCode !== 200) {
      return response(targetCalcResponse.statusCode, JSON.parse(targetCalcResponse.body));
    }

    const targetResult = JSON.parse(targetCalcResponse.body);

    // Optionally add Bedrock explanation — failure is non-fatal
    let targetExplanation = null;
    try {
      targetExplanation = await explainResult(bedrockClient, targetResult, {
        requestId,
        config,
        targetPriceContext: { targetMarginPercent }
      });
    } catch (err) {
      logWarn(
        'interpretScenarioHandler',
        'explain_target_price_failed',
        requestId,
        (err && err.code) || 'EXPLAIN_ERROR'
      );
    }

    logInfo('interpretScenarioHandler', 'target_price_complete', requestId, {
      targetMarginPercent,
      hasExplanation: targetExplanation !== null
    });

    const targetResponseBody = {
      intent: 'calculate_target_price',
      interpretation: {
        intent: 'calculate_target_price',
        confidence: interpretation.confidence,
        clarificationNeeded: false
      },
      result: targetResult
    };

    if (targetExplanation) {
      targetResponseBody.explanation = targetExplanation;
    }

    return response(200, targetResponseBody);
  }

  // ── 7. Legacy intent/confidence check (guards non-v2 Bedrock responses) ──
  // If the response came from an older Bedrock schema that still has
  // clarificationNeeded / no missingFields array, honour it here.
  const intentAllowed = ALLOWED_INTENTS.includes(interpretation.intent);
  const needsLegacyClarification =
    interpretation.clarificationNeeded === true || !intentAllowed;

  if (needsLegacyClarification) {
    logInfo('interpretScenarioHandler', 'clarification_needed', requestId, {
      intentAllowed,
      confidence
    });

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

  // ── 8. Validate extracted parameters ─────────────────────────────────────
  // Support both flat v2 (top-level) and legacy nested (extractedParameters)
  const paramsToValidate = interpretation.extractedParameters ||
    {
      productId: interpretation.productId,
      discountPercent: interpretation.discountPercent,
      quantity: interpretation.quantity
    };

  const { valid, errors: paramErrors } = validateExtractedParameters(paramsToValidate);

  if (!valid) {
    return response(400, {
      error: true,
      code: 'INVALID_EXTRACTED_PARAMETERS',
      message: 'Extracted parameters failed business rule validation',
      errors: paramErrors
    });
  }

  // ── 9. Run the margin calculation ─────────────────────────────────────────
  const calcBody = buildCalculateMarginBody(interpretation);
  const calcEvent = {
    body: JSON.stringify(calcBody)
  };
  const calcContext = { awsRequestId: requestId };

  let calcResponse;
  try {
    calcResponse = await calculateMargin(calcEvent, calcContext);
  } catch (err) {
    logError(err, 'interpretScenarioHandler', requestId, 'calculation_failed');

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

  // ── 10. Optionally add Bedrock explanation ─────────────────────────────────
  let explanation = null;
  try {
    explanation = await explainResult(bedrockClient, result, {
      requestId,
      config
    });
  } catch (err) {
    // Explanation is optional — log the failure but do not fail the request
    logWarn('interpretScenarioHandler', 'explain_result_failed', requestId, (err && err.code) || 'EXPLAIN_ERROR');
  }

  // ── 11. Return full response ───────────────────────────────────────────────
  logInfo('interpretScenarioHandler', 'request_complete', requestId, {
    intent: interpretation.intent,
    hasExplanation: explanation !== null
  });

  // Build the interpretation block — compatible with both v2 flat and v1 nested schemas
  const interpretationBlock = {
    intent: interpretation.intent,
    confidence: interpretation.confidence,
    clarificationNeeded: false
  };

  // Include extractedParameters if present (v1 legacy callers expect it)
  if (interpretation.extractedParameters) {
    interpretationBlock.extractedParameters = interpretation.extractedParameters;
  }

  const responseBody = {
    interpretation: interpretationBlock,
    result
  };

  // Propagate quantity to the response root so the frontend can render totals
  // for multi-unit NL queries (e.g. "vender 30 unidades").
  // The frontend reads interpretation.quantity from the full response object
  // (the whole response is what the frontend calls "interpretation").
  // We only include it when it was actually extracted — omitting it preserves
  // existing behaviour for queries without an explicit quantity.
  const extractedQuantity =
    interpretation.quantity !== undefined ? interpretation.quantity
    : (interpretation.extractedParameters && interpretation.extractedParameters.quantity !== undefined)
      ? interpretation.extractedParameters.quantity
      : undefined;

  if (extractedQuantity !== undefined && extractedQuantity !== null) {
    responseBody.quantity = extractedQuantity;
  }

  if (explanation) {
    responseBody.explanation = explanation;
  }

  return response(200, responseBody);
}

module.exports = { handler, parseBody, validateExtractedParameters, buildCalculateMarginBody };
