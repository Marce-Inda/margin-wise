/**
 * MarginWise API Client
 * HTTP client for communicating with Lambda backend via API Gateway
 */

/**
 * Generate a UUID v4 for request tracing.
 * Uses the native crypto API when available; falls back to a Math.random-based
 * implementation so the client works in any browser without a polyfill.
 *
 * @returns {string} UUID v4 string
 */
function generateUUID() {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  // RFC 4122 compliant v4 UUID fallback
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** Milliseconds before a request is aborted with a timeout error. */
const DEFAULT_TIMEOUT_MS = 30000;

class APIClient {
  /**
   * Initialize API client.
   *
   * Base URL resolution order:
   *   1. Explicit constructor argument
   *   2. window.APP_CONFIG.apiBaseUrl  (injected at runtime by the host page)
   *   3. VITE_API_BASE_URL env var      (injected at build time)
   *   4. http://localhost:3000          (local dev fallback)
   *
   * @param {string} [baseUrl] - API Gateway endpoint base URL
   */
  constructor(baseUrl) {
    this.baseUrl =
      baseUrl ||
      (typeof window !== 'undefined' && window.APP_CONFIG && window.APP_CONFIG.apiBaseUrl) ||
      (typeof process !== 'undefined' && process.env && process.env.VITE_API_BASE_URL) ||
      'http://localhost:3000';

    this.debug =
      typeof process !== 'undefined' &&
      process.env &&
      process.env.VITE_DEBUG === 'true';
  }

  /**
   * Log debug messages (no-op unless VITE_DEBUG=true).
   * @param {string} message
   * @param {*} [data]
   */
  _log(message, data) {
    if (this.debug) {
      console.log(`[APIClient] ${message}`, data || '');
    }
  }

  /**
   * Make an HTTP request with timeout, structured error mapping, and tracing.
   *
   * Error types thrown:
   *   - TimeoutError  — request exceeded DEFAULT_TIMEOUT_MS
   *   - NetworkError  — fetch failed (no connectivity, DNS, CORS, etc.)
   *   - BedrockError  — server returned HTTP 503
   *   - ApiError      — any other non-2xx response
   *
   * @param {string} endpoint - Path relative to baseUrl
   * @param {string} [method='GET'] - HTTP method
   * @param {*} [body=null] - JSON-serialisable request body
   * @returns {Promise<*>} Parsed response body
   */
  async _request(endpoint, method = 'GET', body = null) {
    const url = `${this.baseUrl}${endpoint}`;
    const requestId = generateUUID();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

    const options = {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': requestId,
      },
      signal: controller.signal,
    };

    if (body !== null && body !== undefined) {
      options.body = JSON.stringify(body);
    }

    this._log(`${method} ${endpoint}`, { requestId, body });

    try {
      const response = await fetch(url, options);
      clearTimeout(timeoutId);

      let data;
      try {
        data = await response.json();
      } catch {
        // Response body is not JSON (e.g. empty 204); return null
        data = null;
      }

      if (!response.ok) {
        if (response.status === 503) {
          // Bedrock or downstream service unavailable — structured so the UI
          // can fall back to the form-based flow without crashing.
          const bedrockError = new Error(
            (data && data.message) || 'Service unavailable (Bedrock or downstream)'
          );
          bedrockError.type = 'BedrockError';
          bedrockError.status = 503;
          bedrockError.code = (data && data.code) || 'SERVICE_UNAVAILABLE';
          bedrockError.details = data && data.details;
          this._log('BedrockError', { status: 503, requestId });
          throw bedrockError;
        }

        const apiError = new Error(
          (data && data.message) || `API Error: ${response.status}`
        );
        apiError.type = 'ApiError';
        apiError.status = response.status;
        apiError.code = data && data.code;
        apiError.details = data && data.details;
        this._log(`ApiError: ${apiError.message}`, { status: response.status });
        throw apiError;
      }

      this._log(`Success: ${endpoint}`, data);
      return data;
    } catch (error) {
      clearTimeout(timeoutId);

      // AbortController fires a DOMException with name 'AbortError'
      if (error.name === 'AbortError') {
        const timeoutError = new Error(
          `Request timed out after ${DEFAULT_TIMEOUT_MS / 1000}s: ${endpoint}`
        );
        timeoutError.type = 'TimeoutError';
        timeoutError.status = null;
        timeoutError.code = 'REQUEST_TIMEOUT';
        this._log('TimeoutError', { endpoint, requestId });
        throw timeoutError;
      }

      // TypeError from fetch = network-level failure (offline, DNS, CORS pre-flight)
      if (error.name === 'TypeError') {
        const networkError = new Error(
          'Network error: unable to reach the API. Check your connection.'
        );
        networkError.type = 'NetworkError';
        networkError.status = null;
        networkError.code = 'NETWORK_ERROR';
        networkError.originalError = error;
        this._log('NetworkError', { endpoint, requestId });
        throw networkError;
      }

      // Re-throw structured errors (BedrockError, ApiError) as-is
      throw error;
    }
  }

  // ─── Product endpoints ───────────────────────────────────────────────────

  /**
   * List all products.
   * Maps to GET /api/products (Req-13 AC-1, RF-01).
   *
   * @param {string} [filter='all'] - 'all' | 'demo' | 'custom'
   * @returns {Promise<Object>} { products: Product[] }
   */
  async listProducts(filter = 'all') {
    return this._request(`/api/products?filter=${filter}`);
  }

  /**
   * Get a single product by ID.
   * Maps to GET /api/products/{productId} (Req-13 AC-2).
   *
   * @param {string} productId
   * @returns {Promise<Object>} Product
   */
  async getProduct(productId) {
    return this._request(`/api/products/${encodeURIComponent(productId)}`);
  }

  /**
   * Create a new product.
   * Maps to POST /api/products (Req-13 AC-3, RF-01).
   * Also aliased as /api/products/create for backwards compatibility.
   *
   * @param {Object} productData - Full product payload
   * @returns {Promise<Object>} Created product (201 body)
   */
  async createProduct(productData) {
    return this._request('/api/products', 'POST', productData);
  }

  // ─── Scenario / simulation endpoints ────────────────────────────────────

  /**
   * Calculate base margin for a product (no scenario applied).
   * Maps to POST /api/margin/calculate (task 10.1 requirement).
   *
   * @param {string} productId
   * @param {Object} [params={}] - Optional overrides (price, costs, etc.)
   * @returns {Promise<Object>} Result_Contract
   */
  async calculateMargin(productId, params = {}) {
    return this._request('/api/scenarios/discount', 'POST', {
      productId,
      discountPercent: 0,
      ...params,
    });
  }

  /**
   * Simulate a percentage discount.
   * Maps to POST /api/scenarios/discount (Req-14 AC-1, RF-05).
   *
   * @param {string} productId
   * @param {number} discountPercent - 0–100
   * @returns {Promise<Object>} Result_Contract
   */
  async simulateDiscount(productId, discountPercent) {
    return this._request('/api/scenarios/discount', 'POST', {
      productId,
      discountPercent,
    });
  }

  /**
   * Simulate a 2-for-1 promotion.
   * Maps to POST /api/scenarios/2x1 (Req-14 AC-2, RF-06).
   *
   * @param {string} productId
   * @returns {Promise<Object>} Result_Contract
   */
  async simulate2x1(productId) {
    return this._request('/api/scenarios/2x1', 'POST', { productId });
  }

  /**
   * Simulate a combo offer.
   * Maps to POST /api/scenarios/combo (Req-14 AC-3, RF-07).
   *
   * @param {string[]} productIds
   * @param {number[]} [quantities=[]]
   * @param {number} [comboDiscount=0]
   * @returns {Promise<Object>} Result_Contract with itemized breakdown
   */
  async simulateCombo(productIds, quantities = [], comboDiscount = 0) {
    return this._request('/api/scenarios/combo', 'POST', {
      productIds,
      quantities,
      comboDiscount,
    });
  }

  /**
   * Find the price needed to reach a target margin.
   * Maps to POST /api/scenarios/target-margin (Req-14 AC-4, RF-07).
   *
   * @param {string} productId
   * @param {number} targetMarginPercent - 0–100
   * @returns {Promise<Object>} Result_Contract with required_price
   */
  async calculateTargetPrice(productId, targetMarginPercent) {
    return this._request('/api/scenarios/target-margin', 'POST', {
      productId,
      targetMarginPercent,
    });
  }

  // ─── Natural language / Bedrock endpoints ───────────────────────────────

  /**
   * Interpret a natural language query into structured scenario parameters.
   * Maps to POST /api/query/interpret (Req-15, RF-04).
   * Also aliased as interpretScenario() per task 10.1 naming convention.
   *
   * @param {string} query - Free-text user query
   * @param {Object} [context={}] - Optional context (e.g. lastProductId)
   * @returns {Promise<Object>} { intent, parameters, clarificationNeeded, … }
   */
  async interpretQuery(query, context = {}) {
    return this._request('/api/query/interpret', 'POST', { query, context });
  }

  /**
   * Alias for interpretQuery() — task 10.1 naming convention.
   * Maps to POST /api/query/interpret (SAM-exposed route).
   *
   * NOTE: The original implementation called /api/scenario/interpret which is
   * NOT defined in backend/template.yaml. The correct SAM route is
   * POST /api/query/interpret (InterpretScenarioFunction). This alias now
   * uses the same route as interpretQuery() to stay aligned with SAM.
   *
   * Accepts an optional `previousScenario` object so the backend can resolve
   * relative references (e.g. "¿Y si en vez de 20 % hago 15 %?").
   *
   * Response shapes handled without throwing:
   *   - Standard result (confidence ≥ 0.90, missingFields empty): Result_Contract
   *   - `{ clarificationNeeded: true, clarificationQuestion, fallbackAvailable }` — ask user
   *   - `{ requiresConfirmation: true, parameters, confirmationQuestion, fallbackAvailable }` — confirm before calc
   *
   * @param {string} query - Free-text user query
   * @param {Object} [options={}]
   * @param {string} [options.context=''] - Additional context string
   * @param {Object|null} [options.previousScenario=null] - Last executed scenario for context inheritance
   * @returns {Promise<Object>}
   */
  async interpretScenario(query, { context = '', previousScenario = null } = {}) {
    const body = { query, context };
    if (previousScenario !== null) {
      body.previousScenario = previousScenario;
    }
    return this._request('/api/query/interpret', 'POST', body);
  }

  /**
   * Generate a natural language explanation for a Result_Contract.
   * Maps to POST /api/query/explain (Req-16, RF-10).
   * A 503 from this endpoint means Bedrock is unavailable; the caller should
   * degrade gracefully and display only the numeric results.
   *
   * @param {Object} result - Result_Contract
   * @param {string} [responseStyle='business'] - 'business' | 'short' | 'beginner' | 'detailed'
   * @returns {Promise<Object>} { explanation: string }
   */
  async explainResult(result, responseStyle = 'business') {
    return this._request('/api/query/explain', 'POST', { result, responseStyle });
  }

  // ─── Utility ─────────────────────────────────────────────────────────────

  /**
   * Probe API reachability without touching business data.
   * Returns false instead of throwing so callers can degrade gracefully.
   *
   * @returns {Promise<boolean>}
   */
  async checkHealth() {
    try {
      const response = await fetch(`${this.baseUrl}/health`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-Request-ID': generateUUID(),
        },
        signal: AbortSignal.timeout
          ? AbortSignal.timeout(5000)
          : (() => {
              const c = new AbortController();
              setTimeout(() => c.abort(), 5000);
              return c.signal;
            })(),
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}

// ─── Export ──────────────────────────────────────────────────────────────────

// CommonJS (Node / test runners that don't use a bundler)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = APIClient;
}

// Browser globals: expose the class and a convenience singleton.
// The singleton reads from window.APP_CONFIG.apiBaseUrl so the host page
// can inject the runtime API Gateway URL without a build step.
if (typeof window !== 'undefined') {
  window.APIClient = APIClient;

  /**
   * Singleton instance pre-configured from window.APP_CONFIG.
   * Usage: `apiClient.listProducts()` from any script on the page.
   */
  window.apiClient = new APIClient();
}
