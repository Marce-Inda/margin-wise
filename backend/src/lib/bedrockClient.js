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
        model: modelId,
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
 * Validate interpret query response schema
 * @param {object} response - Response object to validate
 * @returns {object} Validated response (throws if invalid)
 */
function validateInterpretQueryResponse(response) {
  const errors = [];

  // Validate intent
  if (!response.intent || !ALLOWED_INTENTS.includes(response.intent)) {
    errors.push(`intent must be one of: ${ALLOWED_INTENTS.join(', ')}`);
  }

  // Validate confidence score (0-1)
  if (typeof response.confidence !== 'number' || response.confidence < 0 || response.confidence > 1) {
    errors.push('confidence must be a number between 0 and 1');
  }

  // Validate clarificationNeeded is boolean
  if (typeof response.clarificationNeeded !== 'boolean') {
    errors.push('clarificationNeeded must be a boolean');
  }

  // Validate clarificationPrompts is array if clarificationNeeded is true
  if (response.clarificationNeeded && !Array.isArray(response.clarificationPrompts)) {
    errors.push('clarificationPrompts must be an array when clarificationNeeded is true');
  }

  // Validate extractedParameters object
  if (typeof response.extractedParameters !== 'object' || response.extractedParameters === null) {
    errors.push('extractedParameters must be an object');
  } else {
    const params = response.extractedParameters;

    // Validate productId if present (can be null or string)
    if (params.productId !== undefined && params.productId !== null && typeof params.productId !== 'string') {
      errors.push('productId must be a string or null');
    }

    // Validate discount percent if present
    if (params.discountPercent !== undefined && params.discountPercent !== null) {
      if (typeof params.discountPercent !== 'number' || params.discountPercent < 0 || params.discountPercent > 100) {
        errors.push('discountPercent must be a number between 0 and 100');
      }
    }

    // Validate discount fixed if present
    if (params.discountFixed !== undefined && params.discountFixed !== null) {
      if (typeof params.discountFixed !== 'number' || params.discountFixed < 0) {
        errors.push('discountFixed must be a non-negative number');
      }
    }

    // Validate commission percent if present
    if (params.commissionPercent !== undefined && params.commissionPercent !== null) {
      if (typeof params.commissionPercent !== 'number' || params.commissionPercent < 0 || params.commissionPercent > 100) {
        errors.push('commissionPercent must be a number between 0 and 100');
      }
    }

    // Validate target margin percent if present
    if (params.targetMarginPercent !== undefined && params.targetMarginPercent !== null) {
      if (typeof params.targetMarginPercent !== 'number' || params.targetMarginPercent < 0 || params.targetMarginPercent > 100) {
        errors.push('targetMarginPercent must be a number between 0 and 100');
      }
    }

    // Validate promotion type if present
    if (params.promotionType !== undefined && params.promotionType !== null) {
      if (!ALLOWED_PROMOTION_TYPES.includes(params.promotionType)) {
        errors.push(`promotionType must be one of: ${ALLOWED_PROMOTION_TYPES.filter(t => t).join(', ')}, or null`);
      }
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
  const { context = '', requestId = 'unknown', config = {} } = options;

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

  // System prompt is maintained in ./prompts.js (INTERPRET_QUERY_SYSTEM_PROMPT).
  // See prompts.js for full schema, examples, and versioning guidance.
  // Current prompt version: see PROMPT_VERSION in prompts.js.
  const systemPrompt = INTERPRET_QUERY_SYSTEM_PROMPT;

  const userMessage = context 
    ? `Previous context: ${context}\n\nNew query: ${query}`
    : query;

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
  const { tone = 'professional', requestId = 'unknown', config = {} } = options;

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

  const userMessage = `Please explain this pricing simulation result:\n\n${JSON.stringify(result, null, 2)}`;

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
    errorCode = null
  } = metrics;

  const environment = config.environment || 'dev';

  // Log in CloudWatch-friendly format (structured JSON)
  console.log(JSON.stringify({
    type: 'BEDROCK_PERFORMANCE_METRIC',
    timestamp: new Date().toISOString(),
    requestId,
    latencyMs,
    tokensUsed,
    attempt,
    status,
    errorCode,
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
  validateInterpretQueryResponse,
  validateExplainResultResponse,
  parseJSONResponse,
  logPerformanceMetric,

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
