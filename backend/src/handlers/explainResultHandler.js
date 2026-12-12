/**
 * explainResultHandler — AWS Lambda handler
 *
 * Receives a Result_Contract and an optional tone, calls Amazon Bedrock to
 * generate a human-friendly explanation, and returns the explanation text.
 *
 * Flow:
 *   1. Parse and validate the incoming request body
 *   2. Validate the Result_Contract has all required fields
 *   3. Initialize the Bedrock client
 *   4. Call bedrockClient.explainResult(result, { tone })
 *   5. Truncate explanation to ≤ 1000 characters if necessary (Req-16)
 *   6. Return 200 with { explanation, recommendation, sentiment }
 *
 * Response codes:
 *   200 – Success; body contains explanation, recommendation, sentiment
 *   400 – Result_Contract missing required fields
 *   503 – Bedrock service unavailable
 *
 * Requirements: RF-10, Req-11, Req-16
 */

'use strict';

const { initializeBedrockClient, explainResult } = require('../lib/bedrockClient');
const { validateResultContract } = require('../lib/formatters');

/** Maximum length for the explanation text (Req-16). */
const MAX_EXPLANATION_LENGTH = 1000;

/** Accepted tone values. */
const ALLOWED_TONES = ['professional', 'casual'];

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
 * Parse the request body and extract result + tone.
 *
 * Returns `{ result, tone }` on success, or `{ error, code, message }` on failure.
 *
 * @param {object} event - Lambda event
 * @returns {{ result?: object, tone?: string, error?: string, code?: string, message?: string }}
 */
function parseBody(event) {
  if (!event.body) {
    return { error: true, code: 'MISSING_BODY', message: 'Request body is required' };
  }

  let body;
  try {
    body = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
  } catch {
    return { error: true, code: 'INVALID_JSON', message: 'Request body must be valid JSON' };
  }

  if (!body.result || typeof body.result !== 'object' || Array.isArray(body.result)) {
    return {
      error: true,
      code: 'MISSING_RESULT',
      message: 'result is required and must be an object'
    };
  }

  // Validate tone — default to "professional" if absent or invalid
  let tone = 'professional';
  if (body.tone !== undefined) {
    if (!ALLOWED_TONES.includes(body.tone)) {
      return {
        error: true,
        code: 'INVALID_TONE',
        message: `tone must be one of: ${ALLOWED_TONES.join(', ')}`
      };
    }
    tone = body.tone;
  }

  return { result: body.result, tone };
}

/**
 * Truncate a string to at most maxLength characters, appending '…' when cut.
 *
 * @param {string} text
 * @param {number} maxLength
 * @returns {string}
 */
function truncate(text, maxLength) {
  if (text.length <= maxLength) return text;
  // Reserve 1 character for the ellipsis
  return `${text.slice(0, maxLength - 1)}…`;
}

// ── Handler ──────────────────────────────────────────────────────────────────

/**
 * Lambda handler — generate a natural language explanation for a Result_Contract.
 *
 * @param {object} event   - API Gateway proxy event
 * @param {object} context - Lambda context
 * @returns {Promise<object>} Lambda proxy response
 */
async function handler(event, context) {
  const requestId = (context && context.awsRequestId) || 'local';

  console.log(JSON.stringify({
    level: 'info',
    handler: 'explainResultHandler',
    event: 'request_received',
    requestId
  }));

  // ── 1. Parse body ─────────────────────────────────────────────────────────
  const parsed = parseBody(event);
  if (parsed.error) {
    return response(400, {
      error: parsed.code,
      message: parsed.message
    });
  }

  const { result, tone } = parsed;

  // ── 2. Validate Result_Contract structure ─────────────────────────────────
  const { valid, errors: contractErrors } = validateResultContract(result);
  if (!valid) {
    console.log(JSON.stringify({
      level: 'info',
      handler: 'explainResultHandler',
      event: 'invalid_result_contract',
      requestId
    }));

    return response(400, {
      error: 'INVALID_RESULT_CONTRACT',
      message: 'Result_Contract is missing required fields',
      fields: contractErrors
    });
  }

  // ── 3. Load config ────────────────────────────────────────────────────────
  let config = {};
  try {
    const { getConfig } = require('../config/env');
    config = getConfig();
  } catch {
    // Fall back to defaults if env is not fully configured (e.g., local testing)
  }

  // ── 4. Initialize Bedrock client ──────────────────────────────────────────
  let bedrockClient;
  try {
    bedrockClient = initializeBedrockClient(config);
  } catch (err) {
    console.error(JSON.stringify({
      level: 'error',
      handler: 'explainResultHandler',
      event: 'bedrock_init_failed',
      code: (err && err.code) || 'BEDROCK_INIT_ERROR',
      requestId
    }));

    return response(503, {
      error: 'BEDROCK_UNAVAILABLE',
      message: 'Bedrock service unavailable; please use the numeric results displayed'
    });
  }

  // ── 5. Call explainResult ─────────────────────────────────────────────────
  let explanation;
  try {
    explanation = await explainResult(bedrockClient, result, { tone, requestId, config });
  } catch (err) {
    console.error(JSON.stringify({
      level: 'error',
      handler: 'explainResultHandler',
      event: 'explain_result_failed',
      code: (err && err.code) || 'EXPLAIN_ERROR',
      requestId
    }));

    return response(503, {
      error: 'BEDROCK_UNAVAILABLE',
      message: 'Bedrock service unavailable; please use the numeric results displayed'
    });
  }

  // ── 6. Enforce explanation length cap (Req-16) ────────────────────────────
  const truncatedExplanation = truncate(explanation.explanation, MAX_EXPLANATION_LENGTH);

  console.log(JSON.stringify({
    level: 'info',
    handler: 'explainResultHandler',
    event: 'request_complete',
    truncated: truncatedExplanation.length < explanation.explanation.length,
    requestId
  }));

  return response(200, {
    explanation: truncatedExplanation,
    recommendation: explanation.recommendation,
    sentiment: explanation.sentiment
  });
}

module.exports = { handler, parseBody, truncate };
