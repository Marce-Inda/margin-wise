/**
 * Bedrock Integration Client for MarginWise
 * 
 * Handles all interactions with Amazon Bedrock service for:
 * - Natural language query interpretation
 * - Result explanation generation
 * 
 * Features:
 * - Exponential backoff retry logic (3 attempts, 1-4-8 second delays)
 * - 30-second timeout with graceful error handling
 * - Response schema validation
 * - CloudWatch performance metrics logging
 * - Request tracing with X-Request-ID headers
 * 
 * System prompts are defined in ./prompts.js to keep this file focused on
 * API mechanics. Import INTERPRET_QUERY_SYSTEM_PROMPT and
 * EXPLAIN_RESULT_SYSTEM_PROMPT from there for Bedrock calls.
 * 
 * Requirements: RF-04, RF-10, Req-11, Req-15, Req-16
 */

const { BedrockRuntimeClient, InvokeModelCommand } = require('@aws-sdk/client-bedrock-runtime');
const {
  ALLOWED_INTENTS,
  ALLOWED_PROMOTION_TYPES,
  CONFIDENCE_THRESHOLD,
  INTERPRET_QUERY_SYSTEM_PROMPT,
  EXPLAIN_RESULT_SYSTEM_PROMPT,
  COMPARE_SCENARIOS_SYSTEM_PROMPT,
  PROMPT_VERSION
} = require('./prompts');

/**
 * Sentiment classification options
 */
const ALLOWED_SENTIMENTS = [
  'positive',
  'neutral',
  'negative'
];

/**
 * Timeout for Bedrock API calls (30 seconds)
 */
const BEDROCK_TIMEOUT_MS = 30000;

/**
 * Retry configuration: exponential backoff
 */
const RETRY_CONFIG = {
  maxAttempts: 3,
  delays: [1000, 4000, 8000] // milliseconds: 1s, 4s, 8s
};

/**
 * Initialize Bedrock runtime client
 * @param {object} config - Configuration with bedrockModelId and awsRegion
 * @returns {BedrockRuntimeClient} Bedrock client instance
 */
function initializeBedrockClient(config) {
  return new BedrockRuntimeClient({
    region: config.awsRegion
  });
}

/**
 * Sleep for a specified number of milliseconds
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Call Bedrock API with retry logic and timeout
 * 
 * Features:
 * - Exponential backoff: 1s, 4s, 8s for 3 attempts
 * - 30-second timeout
 * - Request tracing with X-Request-ID header
 * - CloudWatch metrics logging
 * 
 * @param {BedrockRuntimeClient} client - Bedrock client instance
 * @param {string} modelId - Model ID (e.g., claude-3-haiku)
 * @param {string} systemPrompt - System prompt for model behavior
 * @param {string} userMessage - User message/query
 * @param {string} requestId - Request ID for tracing
 * @param {object} config - Configuration object with environment info
 * @returns {Promise<string>} Raw response text from Bedrock
 * @throws {Error} With code 'BEDROCK_TIMEOUT', 'BEDROCK_THROTTLED', 'BEDROCK_MODEL_NOT_FOUND', 'BEDROCK_UNAVAILABLE', or 'BEDROCK_ERROR'
 */
async function callBedrock(client, modelId, systemPrompt, userMessage, requestId, config) {
  const startTime = Date.now();
  let lastError = null;

  for (let attempt = 1; attempt <= RETRY_CONFIG.maxAttempts; attempt++) {
    try {
      // Create timeout promise
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => {
          const error = new Error('Bedrock API call timed out after 30 seconds');
          error.code = 'BEDROCK_TIMEOUT';
          error.statusCode = 504;
          reject(error);
        }, BEDROCK_TIMEOUT_MS);
      });

      // Prepare message for Bedrock Claude model (using Messages API format)
      const messagePayload = {
        anthropic_version: 'bedrock-2023-05-31',
        max_tokens: 1024,
        system: systemPrompt,
        messages: [
          {
            role: 'user',
            content: userMessage
          }
        ]
      };

      // Create invoke command
      const command = new InvokeModelCommand({
        modelId,
        contentType: 'application/json',
        accept: 'application/json',
        body: JSON.stringify(messagePayload)
      });

      // Execute with timeout
      const bedrockPromise = client.send(command);
      const response = await Promise.race([bedrockPromise, timeoutPromise]);

      // Parse response — handle ArrayBuffer, TypedArray (Uint8Array), Buffer, and string
      let rawBodyText;
      if (response.body instanceof ArrayBuffer) {
        rawBodyText = Buffer.from(response.body).toString('utf-8');
      } else if (ArrayBuffer.isView(response.body)) {
        // Covers Uint8Array and other typed array views
        rawBodyText = Buffer.from(response.body.buffer, response.body.byteOffset, response.body.byteLength).toString('utf-8');
      } else {
        rawBodyText = response.body.toString('utf-8');
      }

      let responseBody;
      try {
        responseBody = JSON.parse(rawBodyText);
      } catch (parseErr) {
        const error = new Error(`Failed to parse Bedrock response as JSON: ${parseErr.message}`);
        error.code = 'RESPONSE_PARSE_ERROR';
        throw error;
      }

      // Extract text from Claude response (fall back to raw string if no Claude envelope)
      const responseText = responseBody.content?.[0]?.text ?? rawBodyText;

      // Log performance metrics
      const latencyMs = Date.now() - startTime;
      const tokenCount = responseBody.usage?.output_tokens || 0;
      logPerformanceMetric({
        requestId,
        latencyMs,
        tokensUsed: tokenCount,
        attempt,
        status: 'success'
      }, config);

      return responseText;
    } catch (error) {
      lastError = error;

      // Determine error type and decide if we should retry
      const isThrottled = error.name === 'ThrottlingException' || 
                         error.__type?.includes('ThrottlingException') ||
                         error.message?.includes('throttl');
      
      const isModelNotFound = error.name === 'ResourceNotFound' || 
                             error.__type?.includes('ResourceNotFound') ||
                             error.statusCode === 404;

      const isTimeout = error.code === 'BEDROCK_TIMEOUT';
      const isParseError = error.code === 'RESPONSE_PARSE_ERROR';
      
      const isTransient = isThrottled || isTimeout;

      // Determine error response
      let errorResponse;
      if (isParseError) {
        errorResponse = {
          code: 'RESPONSE_PARSE_ERROR',
          message: error.message,
          statusCode: 502,
          shouldRetry: false
        };
      } else if (isModelNotFound) {
        errorResponse = {
          code: 'BEDROCK_MODEL_NOT_FOUND',
          message: `Bedrock model "${modelId}" not found or not accessible`,
          statusCode: 404,
          shouldRetry: false
        };
      } else if (isThrottled) {
        errorResponse = {
          code: 'BEDROCK_THROTTLED',
          message: 'Bedrock service is throttling requests. Please try again.',
          statusCode: 429,
          shouldRetry: attempt < RETRY_CONFIG.maxAttempts
        };
      } else if (isTimeout) {
        errorResponse = {
          code: 'BEDROCK_TIMEOUT',
          message: 'Bedrock API call timed out after 30 seconds',
          statusCode: 504,
          shouldRetry: false
        };
      } else {
        errorResponse = {
          code: 'BEDROCK_ERROR',
          message: error.message || 'Unknown Bedrock error',
          statusCode: error.statusCode || 500,
          shouldRetry: isTransient && attempt < RETRY_CONFIG.maxAttempts
        };
      }

      // Log error
      console.error(`Bedrock call failed (attempt ${attempt}/${RETRY_CONFIG.maxAttempts}):`, {
        code: errorResponse.code,
        message: errorResponse.message,
        requestId,
        modelId
      });

      // If this was the last attempt or error is not retryable, throw
      if (attempt === RETRY_CONFIG.maxAttempts || !errorResponse.shouldRetry) {
        logPerformanceMetric({
          requestId,
          latencyMs: Date.now() - startTime,
          attempt,
          status: 'failed',
          errorCode: errorResponse.code
        }, config);

        const finalError = new Error(errorResponse.message);
        finalError.code = errorResponse.code;
        finalError.statusCode = errorResponse.statusCode;
        throw finalError;
      }

      // Wait before retrying with exponential backoff
      const delayMs = RETRY_CONFIG.delays[attempt - 1];
      console.log(`Retrying Bedrock call in ${delayMs}ms (attempt ${attempt}/${RETRY_CONFIG.maxAttempts})`);
      await sleep(delayMs);
    }
  }

  // Should not reach here, but handle just in case
  const finalError = new Error('Bedrock API unavailable after all retries');
  finalError.code = 'BEDROCK_UNAVAILABLE';
  finalError.statusCode = 503;
  throw finalError;
}

/**
 * Expected top-level keys for the InterpretResult schema (v2).
 * Any key not in this set will cause schema validation to fail.
 * Requirements: 1.2, 1.4
 */
const EXPECTED_INTERPRET_KEYS = [
  'intent',
  'productId',
  'discountPercent',
  'quantity',
  'scenarios',
  'missingFields',
  'confidence',
  'requiresConfirmation'
];

/**
 * Validate interpret query response schema (flat v2 schema).
 *
 * Breaking change from v1: the old nested `extractedParameters` structure
 * and the `clarificationNeeded`/`clarificationPrompts` fields have been
 * removed. All parameters are now top-level fields.
 *
 * Required fields: intent, productId, discountPercent, quantity, scenarios,
 *                  missingFields, confidence, requiresConfirmation
 * Unexpected top-level keys cause rejection (Requirements: 1.4).
 *
 * @param {object} response - Response object to validate
 * @returns {object} Validated response (throws if invalid)
 */
function validateInterpretQueryResponse(response) {
  const errors = [];

  // Reject unexpected top-level properties (Requirements: 1.4)
  const responseKeys = Object.keys(response);
  const unexpectedKeys = responseKeys.filter(k => !EXPECTED_INTERPRET_KEYS.includes(k));
  if (unexpectedKeys.length > 0) {
    errors.push(`unexpected top-level properties: ${unexpectedKeys.join(', ')}`);
  }

  // Validate intent (Requirements: 1.3)
  if (!response.intent || !ALLOWED_INTENTS.includes(response.intent)) {
    errors.push(`intent must be one of: ${ALLOWED_INTENTS.join(', ')}`);
  }

  // Validate confidence score 0–1 (Requirements: 1.2)
  if (typeof response.confidence !== 'number' || response.confidence < 0 || response.confidence > 1) {
    errors.push('confidence must be a number between 0 and 1');
  }

  // Validate requiresConfirmation is boolean (Requirements: 1.2)
  if (typeof response.requiresConfirmation !== 'boolean') {
    errors.push('requiresConfirmation must be a boolean');
  }

  // Validate missingFields is an array of strings (Requirements: 1.2)
  if (!Array.isArray(response.missingFields)) {
    errors.push('missingFields must be an array');
  } else {
    const nonStringItems = response.missingFields.filter(item => typeof item !== 'string');
    if (nonStringItems.length > 0) {
      errors.push('missingFields must contain only strings');
    }
  }

  // Validate productId: string or null (Requirements: 1.2)
  if (response.productId !== null && response.productId !== undefined && typeof response.productId !== 'string') {
    errors.push('productId must be a string or null');
  }

  // Validate discountPercent: number 0–100 or null (Requirements: 1.2)
  if (response.discountPercent !== null && response.discountPercent !== undefined) {
    if (typeof response.discountPercent !== 'number' || response.discountPercent < 0 || response.discountPercent > 100) {
      errors.push('discountPercent must be a number between 0 and 100, or null');
    }
  }

  // Validate quantity: positive integer or null (Requirements: 1.2)
  if (response.quantity !== null && response.quantity !== undefined) {
    if (
      typeof response.quantity !== 'number' ||
      !Number.isInteger(response.quantity) ||
      response.quantity < 1
    ) {
      errors.push('quantity must be a positive integer or null');
    }
  }

  // Validate scenarios: array or null (Requirements: 1.2)
  if (response.scenarios !== null && response.scenarios !== undefined) {
    if (!Array.isArray(response.scenarios)) {
      errors.push('scenarios must be an array or null');
    }
  }

  if (errors.length > 0) {
    const error = new Error(`Invalid interpret query response schema: ${errors.join('; ')}`);
    error.code = 'INVALID_RESPONSE_SCHEMA';
    error.errors = errors;
    throw error;
  }

  return response;
}

/**
 * Validate explain result response schema
 * @param {object} response - Response object to validate
 * @returns {object} Validated response (throws if invalid)
 */
function validateExplainResultResponse(response) {
  const errors = [];

  // Validate explanation is string
  if (typeof response.explanation !== 'string' || response.explanation.trim() === '') {
    errors.push('explanation must be a non-empty string');
  }

  // Validate recommendation is string
  if (typeof response.recommendation !== 'string' || response.recommendation.trim() === '') {
    errors.push('recommendation must be a non-empty string');
  }

  // Validate sentiment
  if (!ALLOWED_SENTIMENTS.includes(response.sentiment)) {
    errors.push(`sentiment must be one of: ${ALLOWED_SENTIMENTS.join(', ')}`);
  }

  if (errors.length > 0) {
    const error = new Error(`Invalid explain result response schema: ${errors.join('; ')}`);
    error.code = 'INVALID_RESPONSE_SCHEMA';
    error.errors = errors;
    throw error;
  }

  return response;
}

/**
 * Parse JSON response with error handling
 * @param {string} text - Text to parse as JSON
 * @returns {object} Parsed JSON object
 * @throws {Error} If JSON is invalid
 */
function parseJSONResponse(text) {
  try {
    // Try to find JSON in the response (in case there's other text)
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('No JSON found in response');
    }
    
    return JSON.parse(jsonMatch[0]);
  } catch (error) {
    const parseError = new Error(`Failed to parse Bedrock response as JSON: ${error.message}`);
    parseError.code = 'RESPONSE_PARSE_ERROR';
    throw parseError;
  }
}

/**
 * Sanitise a user query before sending to Bedrock.
 * - Strips ASCII control characters (0x00-0x1F, 0x7F)
 * - Rejects queries longer than 500 characters
 * @param {string} query
 * @returns {string} cleaned query
 * @throws {Error} with code QUERY_TOO_LONG if length > 500
 * Requirements: 6.2
 */
function sanitiseQuery(query) {
  // Strip control characters
  const cleaned = query.replace(/[\x00-\x1F\x7F]/g, '');

  if (cleaned.length > 500) {
    const error = new Error('Query exceeds maximum length of 500 characters');
    error.code = 'QUERY_TOO_LONG';
    error.statusCode = 400;
    throw error;
  }

  return cleaned;
}

/**
 * Interpret natural language query to extract structured scenario parameters
 * 
 * Uses Bedrock to understand user intent and extract:
 * - intent: Type of scenario (discount, commission, promotion, target margin)
 * - extractedParameters: Structured params (productId, discountPercent, etc.)
 * - confidence: 0-1 confidence score
 * - clarificationNeeded: Whether user needs to clarify something
 * - clarificationPrompts: Questions to ask user if clarification needed
 * 
 * @param {object} client - Bedrock client instance
 * @param {string} query - Natural language user query
 * @param {object} options - Options object
 * @param {string} options.context - Previous conversation context (optional)
 * @param {string} options.requestId - Request ID for tracing
 * @param {object} options.config - Configuration object with bedrockModelId, etc.
 * @returns {Promise<object>} Interpretation result with intent, parameters, confidence
 * @throws {Error} With appropriate error code if Bedrock fails
 */
async function interpretQuery(client, query, options = {}) {
  const { context = '', previousScenario = null, requestId = 'unknown', config = {} } = options;

  // Validate input
  if (!query || typeof query !== 'string' || query.trim() === '') {
    const error = new Error('Query must be a non-empty string');
    error.code = 'INVALID_INPUT';
    error.statusCode = 400;
    throw error;
  }

  if (!client) {
    const error = new Error('Bedrock client is required');
    error.code = 'INVALID_INPUT';
    error.statusCode = 400;
    throw error;
  }

  const modelId = config.bedrockModelId || 'anthropic.claude-3-haiku-20240307-v1:0';

  // Sanitise query: strip control characters, enforce 500-char limit (Requirements: 6.2)
  const sanitisedQuery = sanitiseQuery(query);

  // System prompt is maintained in ./prompts.js (INTERPRET_QUERY_SYSTEM_PROMPT).
  // See prompts.js for full schema, examples, and versioning guidance.
  // Current prompt version: see PROMPT_VERSION in prompts.js.
  const systemPrompt = INTERPRET_QUERY_SYSTEM_PROMPT;

  const userMessage = previousScenario
    ? `Previous scenario: ${JSON.stringify(previousScenario)}\n\nNew query: ${sanitisedQuery}`
    : (context ? `Previous context: ${context}\n\nNew query: ${sanitisedQuery}` : sanitisedQuery);

  try {
    // Call Bedrock with retry logic
    const responseText = await callBedrock(
      client,
      modelId,
      systemPrompt,
      userMessage,
      requestId,
      config
    );

    // Parse JSON response
    const responseData = parseJSONResponse(responseText);

    // Validate schema
    const validatedResponse = validateInterpretQueryResponse(responseData);

    return validatedResponse;
  } catch (error) {
    // Re-throw with consistent error format
    if (!error.code) {
      error.code = 'INTERPRET_QUERY_ERROR';
      error.statusCode = error.statusCode || 500;
    }
    throw error;
  }
}

/**
 * Generate natural language explanation of calculated result
 * 
 * Uses Bedrock to generate a human-friendly explanation of pricing scenario results.
 * Does NOT modify calculated values, only interprets and explains them.
 * 
 * @param {object} client - Bedrock client instance
 * @param {object} result - Result contract with base, scenario, classification, delta
 * @param {object} options - Options object
 * @param {string} options.tone - Tone of explanation: "professional" or "casual" (default: "professional")
 * @param {string} options.requestId - Request ID for tracing
 * @param {object} options.config - Configuration object
 * @returns {Promise<object>} Explanation object with explanation, recommendation, sentiment
 * @throws {Error} With appropriate error code if Bedrock fails
 */
async function explainResult(client, result, options = {}) {
  const {
    tone = 'professional',       // kept for backward compat
    responseStyle = null,        // new: 'short'|'beginner'|'detailed'|'business'
    promotionContext = null,      // new: for 2x1 explanations
    targetPriceContext = null,    // new: for target-price explanations
    requestId = 'unknown',
    config = {}
  } = options;

  // Validate input
  if (!result || typeof result !== 'object') {
    const error = new Error('Result must be an object');
    error.code = 'INVALID_INPUT';
    error.statusCode = 400;
    throw error;
  }

  if (!result.base || !result.scenario || !result.classification) {
    const error = new Error('Result must include base, scenario, and classification fields');
    error.code = 'INVALID_INPUT';
    error.statusCode = 400;
    throw error;
  }

  if (!client) {
    const error = new Error('Bedrock client is required');
    error.code = 'INVALID_INPUT';
    error.statusCode = 400;
    throw error;
  }

  const modelId = config.bedrockModelId || 'anthropic.claude-3-haiku-20240307-v1:0';

  // System prompt is maintained in ./prompts.js (EXPLAIN_RESULT_SYSTEM_PROMPT).
  // See prompts.js for full schema, examples, tone guidance, and versioning.
  // Current prompt version: see PROMPT_VERSION in prompts.js.
  const systemPrompt = EXPLAIN_RESULT_SYSTEM_PROMPT;

  let userMessage = `Please explain this pricing simulation result:\n\n${JSON.stringify(result, null, 2)}`;

  if (responseStyle) {
    userMessage += `\n\nResponse style: ${responseStyle}`;
  }
  if (promotionContext) {
    userMessage += `\n\nPromotion context: ${JSON.stringify(promotionContext, null, 2)}`;
  }
  if (targetPriceContext) {
    userMessage += `\n\nTarget price context: ${JSON.stringify(targetPriceContext, null, 2)}`;
  }

  try {
    // Call Bedrock with retry logic
    const responseText = await callBedrock(
      client,
      modelId,
      systemPrompt,
      userMessage,
      requestId,
      config
    );

    // Parse JSON response
    const responseData = parseJSONResponse(responseText);

    // Validate schema
    const validatedResponse = validateExplainResultResponse(responseData);

    return validatedResponse;
  } catch (error) {
    // Re-throw with consistent error format
    if (!error.code) {
      error.code = 'EXPLAIN_RESULT_ERROR';
      error.statusCode = error.statusCode || 500;
    }
    throw error;
  }
}

/**
 * Validate comparison response schema
 *
 * Required fields:
 * - explanation: non-empty string
 * - recommendation: non-empty string
 * - winner: string or null (not undefined — explicitly null means tie)
 *
 * Requirements: 4.2, 6.1
 *
 * @param {object} response - Response object to validate
 * @returns {object} Validated response (throws if invalid)
 */
function validateComparisonResponse(response) {
  const errors = [];

  // Validate explanation is a non-empty string
  if (typeof response.explanation !== 'string' || response.explanation.trim() === '') {
    errors.push('explanation must be a non-empty string');
  }

  // Validate recommendation is a non-empty string
  if (typeof response.recommendation !== 'string' || response.recommendation.trim() === '') {
    errors.push('recommendation must be a non-empty string');
  }

  // Validate winner: must be explicitly present (not undefined), and must be string or null
  if (!Object.prototype.hasOwnProperty.call(response, 'winner')) {
    errors.push('winner must be present (string or null)');
  } else if (response.winner !== null && typeof response.winner !== 'string') {
    errors.push('winner must be a string or null');
  }

  if (errors.length > 0) {
    const error = new Error(`Invalid comparison response schema: ${errors.join('; ')}`);
    error.code = 'INVALID_RESPONSE_SCHEMA';
    error.errors = errors;
    throw error;
  }

  return response;
}

/**
 * Generate natural language comparison of multiple pricing scenarios
 *
 * Uses Bedrock to compare an array of Result_Contracts and identify the
 * scenario with the best margin. Does NOT modify or recalculate any values.
 *
 * Uses the same 3-retry / 30 s timeout path as explainResult.
 *
 * @param {object} client - Bedrock client instance
 * @param {Array<object>} scenarios - Array of Result_Contracts (at least two)
 * @param {object} options - Options object
 * @param {string} options.requestId - Request ID for tracing
 * @param {object} options.config - Configuration object with bedrockModelId, etc.
 * @returns {Promise<object>} Comparison result with explanation, recommendation, winner
 * @throws {Error} With appropriate error code if input is invalid or Bedrock fails
 *
 * Requirements: 4.2, 6.1
 */
async function explainComparison(client, scenarios, options = {}) {
  const { requestId = 'unknown', config = {} } = options;

  // Validate input
  if (!Array.isArray(scenarios) || scenarios.length < 2) {
    const error = new Error('scenarios must be an array with at least two entries');
    error.code = 'INVALID_INPUT';
    error.statusCode = 400;
    throw error;
  }

  if (!client) {
    const error = new Error('Bedrock client is required');
    error.code = 'INVALID_INPUT';
    error.statusCode = 400;
    throw error;
  }

  const modelId = config.bedrockModelId || 'anthropic.claude-3-haiku-20240307-v1:0';
  const systemPrompt = COMPARE_SCENARIOS_SYSTEM_PROMPT;
  const userMessage = `Compare these pricing scenarios:\n\n${JSON.stringify(scenarios, null, 2)}`;

  try {
    // Call Bedrock with same retry/timeout path as explainResult
    const responseText = await callBedrock(
      client,
      modelId,
      systemPrompt,
      userMessage,
      requestId,
      config
    );

    // Parse JSON response
    const responseData = parseJSONResponse(responseText);

    // Validate schema
    return validateComparisonResponse(responseData);
  } catch (error) {
    // Re-throw with consistent error format
    if (!error.code) {
      error.code = 'EXPLAIN_COMPARISON_ERROR';
      error.statusCode = error.statusCode || 500;
    }
    throw error;
  }
}

/**
 * Log performance metrics to CloudWatch
 * 
 * Logs metrics such as latency, token usage, retry attempts, and status.
 * Does NOT log sensitive business data.
 * 
 * @param {object} metrics - Metrics object
 * @param {string} metrics.requestId - Request ID for tracing
 * @param {number} metrics.latencyMs - Latency in milliseconds
 * @param {number} metrics.tokensUsed - Number of tokens used (output tokens)
 * @param {number} metrics.attempt - Which attempt this was
 * @param {string} metrics.status - Status: "success" or "failed"
 * @param {string} metrics.errorCode - Error code if status is failed
 * @param {object} config - Configuration object with environment info
 */
function logPerformanceMetric(metrics, config = {}) {
  const {
    requestId = 'unknown',
    latencyMs = 0,
    tokensUsed = 0,
    attempt = 1,
    status = 'unknown',
    errorCode = null,
    fallbackUsed = false,          // Requirements: 8.1
    promptVersion = PROMPT_VERSION // Requirements: 6.3
  } = metrics;

  const environment = config.environment || 'dev';

  // Log in CloudWatch-friendly format (structured JSON)
  // NOTE: do NOT add price, cost, margin, or productId here (Requirements: 6.3)
  console.log(JSON.stringify({
    type: 'BEDROCK_PERFORMANCE_METRIC',
    timestamp: new Date().toISOString(),
    requestId,
    latencyMs,
    tokensUsed,
    attempt,
    status,
    errorCode,
    fallbackUsed,
    promptVersion,
    environment
  }));

  // If latency is high, also log as warning
  if (latencyMs > 10000) {
    console.warn(JSON.stringify({
      type: 'BEDROCK_HIGH_LATENCY',
      timestamp: new Date().toISOString(),
      requestId,
      latencyMs,
      environment
    }));
  }
}

module.exports = {
  initializeBedrockClient,
  callBedrock,
  interpretQuery,
  explainResult,
  explainComparison,
  sanitiseQuery,
  validateInterpretQueryResponse,
  validateExplainResultResponse,
  validateComparisonResponse,
  parseJSONResponse,
  logPerformanceMetric,
  EXPECTED_INTERPRET_KEYS,

  // Re-exported from ./prompts.js for callers that import from bedrockClient
  ALLOWED_INTENTS,
  ALLOWED_PROMOTION_TYPES,
  CONFIDENCE_THRESHOLD,
  PROMPT_VERSION,

  // Local constants
  ALLOWED_SENTIMENTS,
  BEDROCK_TIMEOUT_MS,
  RETRY_CONFIG
};
