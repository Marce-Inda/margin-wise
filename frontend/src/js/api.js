/**
 * MarginWise API Client
 * HTTP client for communicating with Lambda backend via API Gateway
 */

class APIClient {
  /**
   * Initialize API client
   * @param {string} baseUrl - API Gateway endpoint base URL
   */
  constructor(baseUrl) {
    this.baseUrl = baseUrl || process.env.VITE_API_BASE_URL || 'http://localhost:3000';
    this.debug = process.env.VITE_DEBUG === 'true';
  }

  /**
   * Log debug messages
   * @param {string} message - Message to log
   * @param {*} data - Optional data to log
   */
  _log(message, data) {
    if (this.debug) {
      console.log(`[APIClient] ${message}`, data || '');
    }
  }

  /**
   * Generate unique request ID for tracing
   * @returns {string} Request ID
   */
  _generateRequestId() {
    return `req-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Make HTTP request to API
   * @param {string} endpoint - API endpoint path
   * @param {string} method - HTTP method (GET, POST, etc.)
   * @param {*} body - Request body for POST/PUT requests
   * @returns {Promise<*>} Response data
   */
  async _request(endpoint, method = 'GET', body = null) {
    const url = `${this.baseUrl}${endpoint}`;
    const requestId = this._generateRequestId();

    const options = {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': requestId,
      },
    };

    if (body) {
      options.body = JSON.stringify(body);
    }

    this._log(`${method} ${endpoint}`, { requestId, body });

    try {
      const response = await fetch(url, options);
      const data = await response.json();

      if (!response.ok) {
        const error = new Error(data.message || `API Error: ${response.status}`);
        error.status = response.status;
        error.code = data.code;
        error.details = data.details;
        this._log(`Error: ${error.message}`, { status: response.status });
        throw error;
      }

      this._log(`Success: ${endpoint}`, data);
      return data;
    } catch (error) {
      if (error.name === 'TypeError') {
        // Network error
        const networkError = new Error('Network error: Unable to connect to API');
        networkError.originalError = error;
        throw networkError;
      }
      throw error;
    }
  }

  /**
   * List all products
   * @param {string} filter - Optional filter ('all', 'demo', 'custom')
   * @returns {Promise<Object>} Products response
   */
  async listProducts(filter = 'all') {
    return this._request(`/api/products?filter=${filter}`);
  }

  /**
   * Get single product details
   * @param {string} productId - Product ID
   * @returns {Promise<Object>} Product data
   */
  async getProduct(productId) {
    return this._request(`/api/products/${productId}`);
  }

  /**
   * Create new product
   * @param {Object} productData - Product data
   * @returns {Promise<Object>} Created product
   */
  async createProduct(productData) {
    return this._request('/api/products/create', 'POST', productData);
  }

  /**
   * Calculate margin for a product at current price
   * @param {string} productId - Product ID
   * @param {Object} params - Optional calculation parameters
   * @returns {Promise<Object>} Result contract with base margin
   */
  async calculateMargin(productId, params = {}) {
    return this._request('/api/scenarios/calculate', 'POST', {
      productId,
      ...params,
    });
  }

  /**
   * Simulate percentage discount
   * @param {string} productId - Product ID
   * @param {number} discountPercent - Discount percentage (0-100)
   * @returns {Promise<Object>} Result contract
   */
  async simulateDiscount(productId, discountPercent) {
    return this._request('/api/scenarios/discount', 'POST', {
      productId,
      discountPercent,
    });
  }

  /**
   * Simulate 2x1 promotion
   * @param {string} productId - Product ID
   * @returns {Promise<Object>} Result contract with 2x1 metrics
   */
  async simulate2x1(productId) {
    return this._request('/api/scenarios/2x1', 'POST', {
      productId,
    });
  }

  /**
   * Simulate combo offer
   * @param {Array<string>} productIds - Array of product IDs
   * @param {Array<number>} quantities - Array of quantities (optional)
   * @param {number} comboDiscount - Combo discount percentage (optional)
   * @returns {Promise<Object>} Result contract with combo metrics
   */
  async simulateCombo(productIds, quantities = [], comboDiscount = 0) {
    return this._request('/api/scenarios/combo', 'POST', {
      productIds,
      quantities,
      comboDiscount,
    });
  }

  /**
   * Calculate price needed to achieve target margin
   * @param {string} productId - Product ID
   * @param {number} targetMarginPercent - Target margin percentage (0-100)
   * @returns {Promise<Object>} Result contract with required price
   */
  async calculateTargetPrice(productId, targetMarginPercent) {
    return this._request('/api/scenarios/target-margin', 'POST', {
      productId,
      targetMarginPercent,
    });
  }

  /**
   * Interpret natural language query
   * @param {string} query - User's natural language query
   * @param {Object} context - Optional context (previous product, etc.)
   * @returns {Promise<Object>} Interpretation with intent and parameters
   */
  async interpretQuery(query, context = {}) {
    return this._request('/api/query/interpret', 'POST', {
      query,
      context,
    });
  }

  /**
   * Generate natural language explanation for results
   * @param {Object} result - Result contract to explain
   * @param {string} tone - Optional tone ('professional', 'casual')
   * @returns {Promise<Object>} Explanation response
   */
  async explainResult(result, tone = 'professional') {
    return this._request('/api/query/explain', 'POST', {
      result,
      tone,
    });
  }

  /**
   * Check API health/connectivity
   * @returns {Promise<boolean>} True if API is reachable
   */
  async checkHealth() {
    try {
      const response = await fetch(`${this.baseUrl}/health`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}

// Export for use in modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = APIClient;
}
