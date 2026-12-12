/**
 * errorHandler.js
 *
 * Centralized error handling and structured logging for MarginWise Lambda functions.
 *
 * ## Logging policy
 *
 * NEVER log (to avoid leaking sensitive business data):
 *   - Product prices, cost components, profit values, margin percentages
 *   - Full natural language query text submitted by the user
 *   - Complete scenario parameters (discountPercent, targetMarginPercent, etc.)
 *   - Any field from a Result_Contract
 *   - DynamoDB item payloads or Bedrock prompt/response content
 *
 * ALWAYS log (safe for CloudWatch Logs Insights):
 *   - Error code (e.g., VALIDATION_ERROR, BEDROCK_TIMEOUT)
 *   - Handler / function name
 *   - AWS Request ID (`context.awsRequestId` or `event.requestContext.requestId`)
 *   - ISO-8601 timestamp
 *   - HTTP status code returned to the caller
 *   - Structured log level: "error" | "warn" | "info"
 *
 * Requirements: RNF-04 (Logging), RNF-05 (Error handling)
 */

'use strict';

// ── Error classes ────────────────────────────────────────────────────────────

/**
 * ValidationError
 *
 * Thrown when user-supplied input fails schema or range validation.
 * Maps to HTTP 400 Bad Request.
 *
 * @example
 * throw new ValidationError('discount must be between 0 and 100%', { discountPercent: '...' });
 */
class ValidationError extends Error {
  /**
   * @param {string} message - Human-readable description of the validation failure
   * @param {Object} [errors] - Optional field-level error map `{ fieldName: "reason" }`
   */
  constructor(message, errors) {
    super(message);
    this.name = 'ValidationError';
    this.code = 'VALIDATION_ERROR';
    this.statusCode = 400;
    // Field-level errors for structured error responses
    this.errors = errors || null;
  }
}

/**
 * BedrockError
 *
 * Thrown when Amazon Bedrock is unavailable, times out, or returns an
 * unexpected response format.
 * Maps to HTTP 503 Service Unavailable.
 *
 * @example
 * throw new BedrockError('Bedrock request timed out after 30 seconds');
 */
class BedrockError extends Error {
  /**
   * @param {string} message - Human-readable description of the failure
   * @param {string} [code]  - Optional specific error code (default: BEDROCK_ERROR)
   */
  constructor(message, code) {
    super(message);
    this.name = 'BedrockError';
    this.code = code || 'BEDROCK_ERROR';
    this.statusCode = 503;
  }
}

/**
 * DynamoDBError
 *
 * Thrown when Amazon DynamoDB is unreachable, returns a capacity error,
 * or the requested item does not exist (when treated as a hard failure).
 * Maps to HTTP 503 Service Unavailable.
 *
 * For product-not-found scenarios that map to HTTP 404, callers should use
 * a plain `Error` with `code: 'PRODUCT_NOT_FOUND'` and handle it explicitly
 * in the handler (as the existing handlers already do).
 *
 * @example
 * throw new DynamoDBError('DynamoDB capacity exceeded');
 */
class DynamoDBError extends Error {
  /**
   * @param {string} message - Human-readable description of the failure
   * @param {string} [code]  - Optional specific error code (default: DYNAMODB_ERROR)
   */
  constructor(message, code) {
    super(message);
    this.name = 'DynamoDBError';
    this.code = code || 'DYNAMODB_ERROR';
    this.statusCode = 503;
  }
}

// ── Structured logging ───────────────────────────────────────────────────────

/**
 * Extract the AWS request ID from the Lambda context or API Gateway event.
 *
 * Checks in order:
 *   1. `context.awsRequestId`  (Lambda context object)
 *   2. `event.requestContext.requestId`  (API Gateway v1)
 *   3. Falls back to 'local' for unit testing / SAM local
 *
 * @param {object} [event]   - Lambda event object
 * @param {object} [context] - Lambda context object
 * @returns {string} Request ID string
 */
function extractRequestId(event, context) {
  if (context && context.awsRequestId) {
    return context.awsRequestId;
  }
  if (event && event.requestContext && event.requestContext.requestId) {
    return event.requestContext.requestId;
  }
  return 'local';
}

/**
 * Emit a structured JSON log entry to stdout (captured by CloudWatch Logs).
 *
 * The log entry contains only fields that are safe to record. Callers must
 * never pass pricing values, query text, or business-sensitive data to any
 * of the `extra` fields.
 *
 * @param {'error'|'warn'|'info'} level     - Log severity
 * @param {string}                handler   - Lambda handler or module name
 * @param {string}                eventName - Short snake_case event identifier
 * @param {string}                requestId - AWS request ID
 * @param {string}                [code]    - Error or event code
 * @param {number}                [statusCode] - HTTP status code being returned
 * @param {Object}                [extra]   - Additional SAFE fields (no business data)
 */
function structuredLog(level, handler, eventName, requestId, code, statusCode, extra) {
  const entry = {
    level,
    handler,
    event: eventName,
    requestId,
    timestamp: new Date().toISOString()
  };

  if (code !== undefined) {
    entry.code = code;
  }

  if (statusCode !== undefined) {
    entry.statusCode = statusCode;
  }

  // Merge any additional safe fields (caller is responsible for not including
  // sensitive data — see logging policy at the top of this file)
  if (extra && typeof extra === 'object') {
    Object.assign(entry, extra);
  }

  if (level === 'error') {
    console.error(JSON.stringify(entry));
  } else if (level === 'warn') {
    console.warn(JSON.stringify(entry));
  } else {
    console.log(JSON.stringify(entry));
  }
}

// ── Error response formatting ────────────────────────────────────────────────

/**
 * Format a structured JSON error response body for Lambda proxy integration.
 *
 * The returned object is the response *body* (not yet serialized). It follows
 * the existing handler convention used throughout the codebase.
 *
 * Shape:
 * ```json
 * {
 *   "error": "VALIDATION_ERROR",
 *   "message": "Human-readable description",
 *   "statusCode": 400,
 *   "errors": { "fieldName": "reason" }   // only for ValidationError
 * }
 * ```
 *
 * @param {Error}  error      - Any Error instance; uses .code and .statusCode
 *                              when available (ValidationError, BedrockError, DynamoDBError)
 * @param {number} [statusCode] - Override status code; defaults to error.statusCode
 *                                or 500 if neither is set
 * @returns {{ error: string, message: string, statusCode: number, errors?: Object }}
 */
function formatErrorResponse(error, statusCode) {
  const resolvedStatusCode =
    statusCode ||
    (error && error.statusCode) ||
    500;

  const code =
    (error && error.code) ||
    'INTERNAL_ERROR';

  const body = {
    error: code,
    message: (error && error.message) || 'An unexpected error occurred. Please try again later.',
    statusCode: resolvedStatusCode
  };

  // Include field-level errors only for ValidationError instances
  if (error instanceof ValidationError && error.errors) {
    body.errors = error.errors;
  }

  return body;
}

/**
 * Build a complete Lambda proxy response from an error.
 *
 * Combines `formatErrorResponse` with the standard response envelope used
 * by all handlers in this codebase. Use this inside catch blocks to avoid
 * repeating boilerplate.
 *
 * @param {Error}  error      - Error instance to format
 * @param {number} [statusCode] - Override status code
 * @returns {{ statusCode: number, headers: Object, body: string }}
 *
 * @example
 * try {
 *   // ...
 * } catch (err) {
 *   const { logError } = require('./errorHandler');
 *   logError(err, 'calculateMarginHandler', requestId);
 *   return buildErrorResponse(err);
 * }
 */
function buildErrorResponse(error, statusCode) {
  const body = formatErrorResponse(error, statusCode);
  return {
    statusCode: body.statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*'
    },
    body: JSON.stringify(body)
  };
}

// ── Convenience logging helpers ──────────────────────────────────────────────

/**
 * Log an error at "error" level.
 *
 * Records: handler name, error code, HTTP status code, request ID, timestamp.
 * Does NOT record: error message text (may contain user-supplied data),
 * stack traces, pricing values, or query content.
 *
 * @param {Error}  error     - The caught error
 * @param {string} handler   - Lambda handler or module name (e.g., 'calculateMarginHandler')
 * @param {string} requestId - AWS request ID from extractRequestId()
 * @param {string} [eventName] - Descriptive event slug (default: 'error')
 */
function logError(error, handler, requestId, eventName) {
  structuredLog(
    'error',
    handler,
    eventName || 'error',
    requestId,
    (error && error.code) || 'UNKNOWN_ERROR',
    (error && error.statusCode) || 500
  );
}

/**
 * Log a warning at "warn" level (e.g., partial failures, fallback activations).
 *
 * @param {string} handler   - Lambda handler or module name
 * @param {string} eventName - Short snake_case event identifier
 * @param {string} requestId - AWS request ID
 * @param {string} [code]    - Optional event/error code
 */
function logWarn(handler, eventName, requestId, code) {
  structuredLog('warn', handler, eventName, requestId, code);
}

/**
 * Log an informational event at "info" level.
 *
 * @param {string} handler   - Lambda handler or module name
 * @param {string} eventName - Short snake_case event identifier
 * @param {string} requestId - AWS request ID
 * @param {Object} [extra]   - Additional SAFE fields to include in the log entry
 */
function logInfo(handler, eventName, requestId, extra) {
  structuredLog('info', handler, eventName, requestId, undefined, undefined, extra);
}

// ── Exports ──────────────────────────────────────────────────────────────────

module.exports = {
  // Error classes
  ValidationError,
  BedrockError,
  DynamoDBError,

  // Logging
  extractRequestId,
  logError,
  logWarn,
  logInfo,
  structuredLog,

  // Response helpers
  formatErrorResponse,
  buildErrorResponse
};
