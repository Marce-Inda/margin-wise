/**
 * MarginWise Main Application
 * Orchestrates API calls, UI rendering, and event handling.
 *
 * Requirements: RF-01, RF-04, RF-05, RNF-04
 *
 * Design constraints:
 *   1. Graceful degradation: 503 from interpretScenario → showFormFallback()
 *   2. No financial math here — all calculations go to the backend
 *   3. Accessibility: every state transition announced via AccessibilityUtils
 *   4. No hardcoded URLs — resolved from window.APP_CONFIG or fallback
 */

/* global APIClient, UIController, AccessibilityUtils */

class MarginWiseApp {
  constructor() {
    // Collaborators injected from globals (set in their respective script files)
    this.apiClient = new APIClient();
    this.ui = new UIController();

    // Application state
    this.currentProductId = null;
    this.currentResult = null;
    this.products = [];
    this.isLoading = false;

    // Mode selection: 'manual' | 'aws'
    this.mode = null;
    this.activeClient = null;

    // Always instantiate ManualClient so the 503 fallback is available in AWS mode too
    this.manualClient = new ManualClient();

    // Resolve mode immediately so activeClient is ready before init()
    this._selectMode();
  }

  // ─── Bootstrap ────────────────────────────────────────────────────────────

  /**
   * Entry point: load products and wire all event listeners.
   * Called once on DOMContentLoaded.
   */
  async init() {
    // _selectMode() already ran in the constructor; just apply UI changes here.
    this._applyModeUI();

    // Skip-link and other page-level a11y setup
    if (typeof AccessibilityUtils !== 'undefined') {
      AccessibilityUtils.initializeSkipLink();
    }

    // Wire all interactions before the first API call so the page is never
    // in an unresponsive state.
    this._attachEventListeners();

    await this.loadProducts();
  }

  // ─── Mode selection ───────────────────────────────────────────────────────

  /**
   * Detect whether an API base URL is configured and set the active client.
   * AWS mode: use APIClient (backed by Lambda / API Gateway).
   * Manual mode: use ManualClient (browser-local engine, no network calls).
   * @private
   */
  _selectMode() {
    const apiBaseUrl =
      (typeof window !== 'undefined' && window.APP_CONFIG && window.APP_CONFIG.apiBaseUrl) ||
      (typeof process !== 'undefined' && process.env && process.env.VITE_API_BASE_URL) ||
      '';

    if (apiBaseUrl) {
      this.mode = 'aws';
      this.activeClient = this.apiClient;
    } else {
      this.mode = 'manual';
      this.activeClient = this.manualClient;
    }
  }

  /**
   * Adjust UI visibility based on the selected mode.
   * Manual mode: hide the natural-language query form; show the manual form.
   * AWS mode: leave default visibility (query form visible, manual form hidden).
   * @private
   */
  _applyModeUI() {
    if (this.mode !== 'manual') return;

    const formConsulta = document.getElementById('form-consulta');
    if (formConsulta) {
      formConsulta.hidden = true;
      formConsulta.setAttribute('aria-hidden', 'true');
    }

    const formManual = document.getElementById('form-manual');
    if (formManual) {
      formManual.hidden = false;
      formManual.removeAttribute('aria-hidden');
    }
  }

  // ─── Data loading ─────────────────────────────────────────────────────────

  /**
   * Fetch the product list from the API.
   * Falls back to local `data/products.json` if the API is unreachable
   * (network error or non-2xx response).
   *
   * Requirement: RF-01, RNF-04
   */
  async loadProducts() {
    this._setLoading(true, 'Cargando productos…');

    try {
      let response;
      try {
        response = await this.activeClient.listProducts();
      } catch (apiError) {
        // Any connectivity or API error → fall back to embedded demo data
        console.warn('[app] API unavailable, loading fallback products:', apiError.message);
        response = await this._loadFallbackProducts();

        // Show catalog fallback notice for 503 or network errors (Req 13 AC-2)
        if (apiError.status === 503 || apiError.type === 'NetworkError') {
          const catalogNotice = document.getElementById('local-fallback-notice');
          if (catalogNotice) {
            catalogNotice.textContent = 'Catálogo cargado localmente (el servidor no está disponible).';
            catalogNotice.hidden = false;
          }
        }
      }

      // The API may return { products: [...] } or a bare array
      this.products = Array.isArray(response) ? response : (response.products || []);

      if (this.products.length === 0) {
        throw new Error('El catálogo de productos está vacío.');
      }

      this.ui.renderProductSelector(this.products);
      this._announce(`${this.products.length} productos disponibles.`, 'polite');
    } catch (err) {
      console.error('[app] loadProducts failed:', err);
      this.ui.showError('No se pudo cargar el catálogo de productos. Recargá la página.');
      this._announce('Error al cargar productos.', 'assertive');
    } finally {
      this._setLoading(false);
    }
  }

  /**
   * Extend the loadProducts() catch block to show the catalog fallback notice.
   * Falls back to embedded demo data and shows a notice banner.
   * @private
   */
  async _loadFallbackProducts() {
    const response = await fetch('data/products.json');
    if (!response.ok) {
      throw new Error(`Failed to load fallback data: ${response.status}`);
    }
    return response.json();
  }

  // ─── Event wiring ─────────────────────────────────────────────────────────

  /**
   * Attach all DOM event listeners.
   * Uses event delegation on the document for elements that may be
   * dynamically inserted (e.g. the product radio group).
   * @private
   */
  _attachEventListeners() {
    // ── Product selection (radio buttons) ──────────────────────────────────
    // Delegate from document because ui.js dynamically renders the radio group.
    document.addEventListener('change', (e) => {
      if (e.target.name === 'productId') {
        this.handleProductSelect(e.target.value);
      }
      // Scenario type toggle inside the manual form
      if (e.target.name === 'scenarioType') {
        this._handleScenarioTypeChange(e.target.value);
      }
    });

    // ── Natural language query form ─────────────────────────────────────────
    const formConsulta = document.getElementById('form-consulta');
    if (formConsulta) {
      formConsulta.addEventListener('submit', (e) => {
        e.preventDefault();
        const query = (document.getElementById('input-consulta')?.value || '').trim();
        this.handleScenarioQuery(query);
      });
    }

    // ── Manual fallback form ────────────────────────────────────────────────
    const formManual = document.getElementById('form-manual');
    if (formManual) {
      formManual.addEventListener('submit', (e) => {
        e.preventDefault();
        this.handleFormBasedScenario(new FormData(formManual));
      });
    }

    // ── Retry button inside the results error banner ────────────────────────
    const btnReintentar = document.getElementById('btn-reintentar');
    if (btnReintentar) {
      btnReintentar.addEventListener('click', () => {
        this._clearResultsError();
        if (this.currentProductId) {
          // Re-submit whichever form was last visible
          const formManual = document.getElementById('form-manual');
          const formConsulta = document.getElementById('form-consulta');
          if (formManual && !formManual.hidden) {
            formManual.requestSubmit();
          } else if (formConsulta && !formConsulta.hidden) {
            formConsulta.requestSubmit();
          }
        }
      });
    }

    // ── Keyboard shortcut: Escape to clear ─────────────────────────────────
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this._clearResultsError();
      }
    });
  }

  // ─── User interaction handlers ────────────────────────────────────────────

  /**
   * Called when the user selects a product radio button.
   * Stores the selection and enables the scenario input.
   *
   * @param {string} productId
   */
  handleProductSelect(productId) {
    const product = this.products.find((p) => p.productId === productId);
    if (!product) {
      console.warn('[app] Unknown productId:', productId);
      return;
    }

    this.currentProductId = productId;

    // Enable the natural language query input (may be disabled until a product
    // is chosen on first load)
    const inputConsulta = document.getElementById('input-consulta');
    if (inputConsulta) {
      inputConsulta.disabled = false;
    }
    const btnAnalizar = document.getElementById('btn-analizar');
    if (btnAnalizar) {
      btnAnalizar.disabled = false;
    }

    // Clear any stale validation error on the product section
    this.ui.clearError('producto');

    this._announce(`Producto seleccionado: ${product.name}`, 'polite');
  }

  /**
   * Process a natural language query.
   * Calls interpretScenario (Bedrock); on 503 falls back to the manual form.
   *
   * @param {string} query - Free text from the user
   * Requirements: RF-04
   */
  async handleScenarioQuery(query) {
    if (!this._assertProductSelected()) return;

    // Validate query input
    if (!query) {
      this.ui.showError('Escribí tu pregunta antes de continuar.', 'input-consulta');
      return;
    }

    this._setLoading(true, 'Interpretando tu pregunta…');
    this._clearResultsError();

    try {
      // interpretScenario calls POST /api/scenario/interpret (Bedrock)
      // Always uses apiClient directly — Bedrock path, no local fallback available.
      const interpretation = await this.apiClient.interpretScenario(query, {
        productId: this.currentProductId,
      });
      // If Bedrock asks for clarification, surface the question instead of
      // proceeding with a low-confidence interpretation.
      if (interpretation.clarificationNeeded) {
        this._showClarification(interpretation);
        this._setLoading(false);
        return;
      }

      // Execute the interpreted scenario deterministically
      const result = await this._executeIntent(interpretation);
      await this._presentResult(result);

    } catch (err) {
      this._setLoading(false);
      console.error('[app] handleScenarioQuery error:', err);

      if (err.type === 'BedrockError' || err.status === 503) {
        // Bedrock unavailable — degrade to manual form
        this.ui.showFormFallback();
        this._announce(
          'Interpretación de lenguaje natural no disponible. Usá el formulario.',
          'polite'
        );
      } else {
        this.ui.showResultError(
          err.message || 'No se pudo procesar tu pregunta. Intentá de nuevo.'
        );
      }
    }
  }

  /**
   * Process a manual form submission (Bedrock fallback path).
   * Reads the selected scenario type and calls the appropriate API endpoint.
   *
   * @param {FormData} formData
   * Requirements: RF-05
   */
  async handleFormBasedScenario(formData) {
    if (!this._assertProductSelected()) return;

    const scenarioType = formData.get('scenarioType') || 'discount';
    this._setLoading(true, 'Calculando escenario…');
    this._clearResultsError();

    try {
      const quantity = this._validateQuantity(formData, scenarioType);
      if (quantity === null) {
        this._setLoading(false);
        return;
      }

      const result = await this._executeFormScenario(scenarioType, formData);
      await this._presentResult(result);
      this.ui.renderOperationTotals(result, quantity, scenarioType);
    } catch (err) {
      this._setLoading(false);
      console.error('[app] handleFormBasedScenario error:', err);
      this.ui.showResultError(
        err.message || 'No se pudo calcular el escenario. Revisá los valores ingresados.'
      );
    }
  }

  // ─── Quantity validation ──────────────────────────────────────────────────

  /**
   * Validate the quantity field for the given scenario type.
   * Returns the parsed integer on success, or null if validation failed.
   * Shows an inline error and does NOT throw.
   *
   * @param {FormData} formData
   * @param {string} scenarioType
   * @returns {number|null}
   * @private
   */
  _validateQuantity(formData, scenarioType) {
    const fieldMap = {
      discount: 'input-cantidad-discount',
      '2x1': 'input-cantidad-2x1',
      combo: 'input-cantidad-combo',
      'target-margin': 'input-cantidad-target-margin',
    };
    const fieldId = fieldMap[scenarioType] || 'input-cantidad-discount';
    const raw = (formData.get('quantity') || '').trim();

    // Empty value: default to 1 (matches the HTML default value="1")
    if (raw === '' || raw === null) {
      return 1;
    }

    const q = parseInt(raw, 10);

    if (isNaN(q) || q < 1 || String(q) !== raw) {
      this.ui.showError('La cantidad debe ser un número entero positivo (mínimo 1).', fieldId);
      return null;
    }

    if (scenarioType === '2x1' && q % 2 !== 0) {
      this.ui.showError(
        'En 2x1 las unidades entregadas deben ser pares (mínimo 2).',
        fieldId
      );
      return null;
    }

    return q;
  }

  /**
   * Execute a call with 503/NetworkError fallback to ManualClient.
   * Only active in AWS mode — in manual mode, awsCall and manualCall are identical.
   *
   * @param {Function} awsCall - Async function using this.activeClient
   * @param {Function} manualCall - Async function using this.manualClient as fallback
   * @returns {Promise<Object>}
   * @private
   */
  async _executeWithFallback(awsCall, manualCall) {
    if (this.mode !== 'aws') {
      return awsCall();
    }
    try {
      return await awsCall();
    } catch (err) {
      if (err.status === 503 || err.type === 'NetworkError') {
        const result = await manualCall();
        this.ui.showLocalFallbackNotice();
        return result;
      }
      throw err;
    }
  }

  /**
   * Execute the scenario described by a Bedrock interpretation object.
   *
   * @param {{ intent: string, productId?: string, discountPercent?: number, … }} interpretation
   * @returns {Promise<Object>} Result_Contract
   * @private
   */
  async _executeIntent(interpretation) {
    // If the interpret response already carries a computed result, use it directly
    // without making a second simulation call (Req 12 AC-2).
    if (interpretation.result && !interpretation.clarificationNeeded) {
      return interpretation.result;
    }

    const productId = interpretation.productId || this.currentProductId;

    switch (interpretation.intent) {
      case 'simulate_discount':
        return this._executeWithFallback(
          () => this.activeClient.simulateDiscount(productId, interpretation.discountPercent ?? 0),
          () => this.manualClient.simulateDiscount(productId, interpretation.discountPercent ?? 0)
        );

      case 'simulate_2x1':
      case 'simulate_promotion':
        if (interpretation.promotionType === 'combo') {
          const ids = interpretation.productIds || [productId];
          const qtys = interpretation.quantities || [];
          const disc = interpretation.comboDiscount || 0;
          return this._executeWithFallback(
            () => this.activeClient.simulateCombo(ids, qtys, disc),
            () => this.manualClient.simulateCombo(ids, qtys, disc)
          );
        }
        return this._executeWithFallback(
          () => this.activeClient.simulate2x1(productId),
          () => this.manualClient.simulate2x1(productId)
        );

      case 'simulate_target_margin': {
        const target = interpretation.targetMarginPercent ?? 40;
        return this._executeWithFallback(
          () => this.activeClient.calculateTargetPrice(productId, target),
          () => this.manualClient.calculateTargetPrice(productId, target)
        );
      }

      case 'calculate_margin':
      default:
        return this._executeWithFallback(
          () => this.activeClient.calculateMargin(productId),
          () => this.manualClient.calculateMargin(productId)
        );
    }
  }

  /**
   * Execute a scenario from the manual fallback form values.
   *
   * @param {string} scenarioType - Value of the scenarioType radio
   * @param {FormData} formData
   * @returns {Promise<Object>} Result_Contract
   * @private
   */
  async _executeFormScenario(scenarioType, formData) {
    const productId = this.currentProductId;

    switch (scenarioType) {
      case 'discount': {
        const discountPercent = parseFloat(formData.get('discountPercent'));
        if (discountPercent === 100) {
          throw new Error('Un descuento del 100 % resulta en precio $0, lo que no permite calcular el margen.');
        }
        if (isNaN(discountPercent) || discountPercent < 0 || discountPercent > 100) {
          throw new Error('El descuento debe ser un número entre 0 y 100.');
        }
        return this._executeWithFallback(
          () => this.activeClient.simulateDiscount(productId, discountPercent),
          () => this.manualClient.simulateDiscount(productId, discountPercent)
        );
      }

      case '2x1':
        return this._executeWithFallback(
          () => this.activeClient.simulate2x1(productId),
          () => this.manualClient.simulate2x1(productId)
        );

      case 'combo': {
        const comboProductIds = formData.getAll('comboProductIds');
        if (comboProductIds.length < 2) {
          throw new Error('Seleccioná al menos 2 productos para el combo.');
        }
        const comboDiscount = parseFloat(formData.get('comboDiscountPercent') || '0') || 0;
        return this._executeWithFallback(
          () => this.activeClient.simulateCombo(comboProductIds, [], comboDiscount),
          () => this.manualClient.simulateCombo(comboProductIds, [], comboDiscount)
        );
      }

      case 'target-margin': {
        const targetMarginPercent = parseFloat(formData.get('targetMarginPercent'));
        if (isNaN(targetMarginPercent) || targetMarginPercent < 0 || targetMarginPercent > 99.9) {
          throw new Error('El margen objetivo debe ser un número entre 0 y 99.9.');
        }
        return this._executeWithFallback(
          () => this.activeClient.calculateTargetPrice(productId, targetMarginPercent),
          () => this.manualClient.calculateTargetPrice(productId, targetMarginPercent)
        );
      }

      default:
        throw new Error(`Tipo de escenario desconocido: ${scenarioType}`);
    }
  }

  // ─── Result presentation ──────────────────────────────────────────────────

  /**
   * Render a Result_Contract and optionally request a Bedrock explanation.
   * Always shows the numeric results even when the explanation call fails.
   *
   * @param {Object} result - Result_Contract from the backend
   * @private
   */
  async _presentResult(result) {
    this.currentResult = result;

    // Render the numbers immediately — explanation is optional
    this.ui.renderResults(result);
    this._setLoading(false);
    this.ui.focusResults();

    // Try to get an AI explanation; degrade silently if Bedrock is unavailable
    let explanationData = null;
    try {
      const explanationResponse = await this.apiClient.explainResult(result);
      if (explanationResponse && explanationResponse.explanation) {
        explanationData = explanationResponse;
      }
    } catch (explanationErr) {
      // Not a user-visible error — just skip the explanation panel
      console.warn('[app] explainResult failed (non-critical):', explanationErr.message);
    }

    this.ui.renderExplanation(explanationData);

    this._announce('Resultados del escenario listos.', 'polite');
  }

  // ─── Scenario type toggle (manual form) ──────────────────────────────────

  /**
   * Show only the fields relevant to the selected scenario type.
   * The other field groups are hidden to avoid cluttering the form.
   *
   * @param {string} scenarioType
   * @private
   */
  _handleScenarioTypeChange(scenarioType) {
    const groups = {
      discount: 'campos-descuento',
      '2x1': 'campos-2x1',
      combo: 'campos-combo',
      'target-margin': 'campos-margen',
    };

    Object.entries(groups).forEach(([type, id]) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.hidden = type !== scenarioType;
    });
  }

  // ─── Clarification handling ───────────────────────────────────────────────

  /**
   * Surface a clarification request from Bedrock to the user.
   * Shows the clarification panel (pre-existing in index.html).
   *
   * @param {{ clarificationMessage?: string, clarificationPrompts?: string[] }} interpretation
   * @private
   */
  _showClarification(interpretation) {
    const panel = document.getElementById('clarification-panel');
    const msgEl = document.getElementById('clarification-message');
    const listEl = document.getElementById('clarification-prompts');

    if (!panel) return;

    if (msgEl) {
      msgEl.textContent =
        interpretation.clarificationMessage ||
        'Necesito un poco más de información para entender tu pregunta.';
    }

    if (listEl) {
      listEl.innerHTML = '';
      const prompts = interpretation.clarificationPrompts || [];
      prompts.forEach((prompt) => {
        const li = document.createElement('li');
        li.textContent = prompt;
        listEl.appendChild(li);
      });
    }

    panel.hidden = false;
    this._announce('Se necesita información adicional. Revisá las sugerencias.', 'polite');
  }

  // ─── Loading state ────────────────────────────────────────────────────────

  /**
   * Toggle the loading spinner and disable/enable all submit buttons.
   *
   * @param {boolean} loading
   * @param {string}  [message] - Announced to screen readers when loading starts
   * @private
   */
  _setLoading(loading, message = 'Cargando…') {
    this.isLoading = loading;
    this.ui.setLoading(loading);

    if (loading && message) {
      this._announce(message, 'polite');
    }
  }

  // ─── Error recovery ───────────────────────────────────────────────────────

  /**
   * Hide the results error banner so the user can try again with a clean slate.
   * @private
   */
  _clearResultsError() {
    const errorBanner = document.getElementById('resultado-error');
    if (errorBanner) {
      errorBanner.hidden = true;
    }
  }

  // ─── Guards ───────────────────────────────────────────────────────────────

  /**
   * Verify that a product has been chosen.
   * Shows an accessible error and returns false when no product is selected.
   *
   * @returns {boolean}
   * @private
   */
  _assertProductSelected() {
    if (this.currentProductId) return true;

    this.ui.showError('Primero seleccioná un producto de la lista.', 'product-radio-group');
    this._announce('Por favor, seleccioná un producto antes de continuar.', 'assertive');
    return false;
  }

  // ─── Utilities ────────────────────────────────────────────────────────────

  /**
   * Thin wrapper around AccessibilityUtils.announceToScreenReader.
   * No-ops gracefully if the utility is not available.
   *
   * @param {string}           message
   * @param {'polite'|'assertive'} urgency
   * @private
   */
  _announce(message, urgency = 'polite') {
    if (typeof AccessibilityUtils !== 'undefined') {
      AccessibilityUtils.announceToScreenReader(message, urgency === 'polite');
    }
  }
}

// ─── Bootstrap ────────────────────────────────────────────────────────────────

// Wait for all deferred scripts to have executed before constructing the app.
// (formatter.js, accessibility.js, api.js, ui.js all use `defer` in index.html.)
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', _bootstrapApp);
} else {
  _bootstrapApp();
}

function _bootstrapApp() {
  const app = new MarginWiseApp();
  app.init();

  // Expose as a singleton for debugging from the browser console.
  if (typeof window !== 'undefined') {
    window.marginwiseApp = app;
  }
}

// CommonJS export for test environments
if (typeof module !== 'undefined' && module.exports) {
  module.exports = MarginWiseApp;
}
