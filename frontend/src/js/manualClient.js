/**
 * ManualClient
 *
 * Browser-local simulation client. Uses window.MarginWiseEngine (from engine.bundle.js)
 * to run all calculations without any network calls to the backend.
 *
 * Mirrors the APIClient interface so app.js can swap clients transparently.
 *
 * Requirements: Req 3 AC-1 through AC-8
 */

class ManualClient {
  constructor() {
    this._catalogCache = null;
    this._loadThresholds();
  }

  // ─── Internal helpers ─────────────────────────────────────────────────────

  /**
   * Load rentability thresholds from APP_CONFIG or fall back to defaults.
   * @private
   */
  _loadThresholds() {
    const config =
      (typeof window !== 'undefined' && window.APP_CONFIG && window.APP_CONFIG.thresholds) || {};
    this._thresholds = {
      safe: typeof config.safe === 'number' ? config.safe : 40,
      caution: typeof config.caution === 'number' ? config.caution : 20,
    };
  }

  /**
   * Fetch and cache the product catalog from data/products.json.
   * Returns the cached array on subsequent calls without a network request.
   *
   * @returns {Promise<Array>} Array of product objects
   */
  async listProducts() {
    if (this._catalogCache !== null) {
      return this._catalogCache;
    }

    const res = await fetch('data/products.json');
    if (!res.ok) {
      return Promise.reject({
        status: res.status,
        code: 'CATALOG_LOAD_ERROR',
        message: `No se pudo cargar el catálogo (HTTP ${res.status}).`,
      });
    }

    const products = await res.json();
    this._catalogCache = products;
    return products;
  }

  /**
   * Find a product in the cache by productId.
   * Requires the cache to be populated via listProducts() first.
   *
   * @param {string} productId
   * @returns {Object} Product object
   * @throws {{ status, code, message }}
   * @private
   */
  _getProduct(productId) {
    const products = this._catalogCache || [];
    const product = products.find((p) => p.productId === productId);
    if (!product) {
      throw { status: 404, code: 'PRODUCT_NOT_FOUND', message: 'Producto no encontrado.' };
    }
    return product;
  }

  /**
   * Validate that a discount value is a number in [0, 100].
   *
   * @param {*} d
   * @throws {{ status, code, message }}
   * @private
   */
  _validateDiscount(d) {
    if (typeof d !== 'number' || isNaN(d) || d < 0 || d > 100) {
      throw { status: 400, code: 'INVALID_PARAMETER', message: 'discountPercent inválido.' };
    }
  }

  // ─── Serialization helper ─────────────────────────────────────────────────

  /**
   * Convert all Decimal instances in an object to plain numbers, recursively.
   * Also adds formulaVersion and timestamp to the top-level result.
   *
   * @param {Object} result - Raw Result_Contract from the engine
   * @returns {Object} Serialized result with plain numbers
   * @private
   */
  _serialize(result) {
    const serialize = (val) => {
      if (val === null || val === undefined) return val;
      if (typeof val === 'object' && typeof val.toNumber === 'function') return val.toNumber();
      if (Array.isArray(val)) return val.map(serialize);
      if (typeof val === 'object') {
        const out = {};
        for (const key of Object.keys(val)) {
          out[key] = serialize(val[key]);
        }
        return out;
      }
      return val;
    };

    const serialized = serialize(result);
    serialized.formulaVersion = serialized.formulaVersion || '1.0';
    serialized.timestamp = serialized.timestamp || new Date().toISOString();
    return serialized;
  }

  // ─── Simulation methods ───────────────────────────────────────────────────

  /**
   * Calculate base margin for a product (no discount applied).
   *
   * @param {string} productId
   * @returns {Promise<Object>} Result_Contract
   */
  async calculateMargin(productId) {
    try {
      const product = this._getProduct(productId);
      const engine = window.MarginWiseEngine;
      const result = engine.simulateDiscountScenario(
        product,
        0,
        this._thresholds,
        engine.classifyRentability
      );
      return this._serialize(result);
    } catch (err) {
      if (err.status) throw err;
      throw { status: 400, code: 'CALCULATION_ERROR', message: err.message };
    }
  }

  /**
   * Simulate a percentage discount.
   *
   * @param {string} productId
   * @param {number} discountPercent - 0–100
   * @returns {Promise<Object>} Result_Contract
   */
  async simulateDiscount(productId, discountPercent) {
    try {
      this._validateDiscount(discountPercent);
      const product = this._getProduct(productId);
      const engine = window.MarginWiseEngine;
      const result = engine.simulateDiscountScenario(
        product,
        discountPercent,
        this._thresholds,
        engine.classifyRentability
      );
      return this._serialize(result);
    } catch (err) {
      if (err.status) throw err;
      throw { status: 400, code: 'CALCULATION_ERROR', message: err.message };
    }
  }

  /**
   * Simulate a 2-for-1 promotion.
   *
   * @param {string} productId
   * @returns {Promise<Object>} Result_Contract with additionalContext.transactionMetrics
   */
  async simulate2x1(productId) {
    try {
      const product = this._getProduct(productId);
      const engine = window.MarginWiseEngine;
      const result = engine.simulate2x1Promotion(
        product,
        this._thresholds,
        engine.classifyRentability
      );
      return this._serialize(result);
    } catch (err) {
      if (err.status) throw err;
      throw { status: 400, code: 'CALCULATION_ERROR', message: err.message };
    }
  }

  /**
   * Simulate a combo offer.
   *
   * @param {string[]} productIds
   * @param {number[]} [quantities=[]] - Defaults to [1, 1, ...] when empty
   * @param {number} [comboDiscount=0]
   * @returns {Promise<Object>} Result_Contract with itemized breakdown
   */
  async simulateCombo(productIds, quantities = [], comboDiscount = 0) {
    try {
      const resolvedQuantities =
        quantities.length === 0
          ? Array(productIds.length).fill(1)
          : quantities;

      const products = productIds.map((id) => this._getProduct(id));
      const engine = window.MarginWiseEngine;
      const result = engine.simulateCombo(
        products,
        resolvedQuantities,
        comboDiscount,
        this._thresholds,
        engine.classifyRentability
      );
      return this._serialize(result);
    } catch (err) {
      if (err.status) throw err;
      throw { status: 400, code: 'CALCULATION_ERROR', message: err.message };
    }
  }

  /**
   * Find the price needed to reach a target margin.
   *
   * @param {string} productId
   * @param {number} targetMarginPercent - Must be < 100
   * @returns {Promise<Object>} Result_Contract with required price
   */
  async calculateTargetPrice(productId, targetMarginPercent) {
    try {
      if (typeof targetMarginPercent !== 'number' || targetMarginPercent >= 100) {
        throw { status: 400, code: 'INVALID_PARAMETER', message: 'targetMarginPercent debe ser menor a 100.' };
      }
      const product = this._getProduct(productId);
      const engine = window.MarginWiseEngine;
      const result = engine.findTargetPrice(
        product,
        targetMarginPercent,
        this._thresholds,
        engine.classifyRentability
      );
      return this._serialize(result);
    } catch (err) {
      if (err.status) throw err;
      throw { status: 400, code: 'CALCULATION_ERROR', message: err.message };
    }
  }
}

// ─── Export ───────────────────────────────────────────────────────────────────

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ManualClient;
}

if (typeof window !== 'undefined') {
  window.ManualClient = ManualClient;
}
