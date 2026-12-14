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

/* global APIClient, UIController, AccessibilityUtils, ManualGuidedAssistant, explainGuidedResult, MarginWiseFormatter */

const EXAMPLE_PRODUCT_ID = 'cafe_mediano';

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

    // Conversation context: last executed scenario parameters, used to resolve
    // relative follow-up queries (e.g. "¿Y si en vez de 20 % hago 15 %?").
    // Requirement: 2.5
    this._previousScenario = null;

    // Pending clarification state: holds the original query while waiting for
    // the user to answer a clarification question.
    this._pendingClarificationQuery = null;

    // Explanation response style — updated by the response-style picker (Req 3.1).
    this._responseStyle = 'business';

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

    // Render the response-style picker before wiring listeners so the radio
    // buttons exist in the DOM when _attachEventListeners() runs (Req 3.1).
    this.ui.renderResponseStylePicker();

    // Wire all interactions before the first API call so the page is never
    // in an unresponsive state.
    this._attachEventListeners();

    await this.loadProducts();

    const assistantPanel = document.getElementById('asistente-manual');
    if (this.mode === 'manual' && assistantPanel && this.products.length > 0) {
      new ManualGuidedAssistant(assistantPanel, this.products, (scenario) => this.handleGuidedScenario(scenario));
    }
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
      const exampleButton = document.getElementById('btn-probar-ejemplo');
      if (exampleButton) {
        exampleButton.hidden = !this.products.some((product) => product.productId === EXAMPLE_PRODUCT_ID);
      }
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
      // Response style selector (Req 3.1)
      if (e.target.name === 'response-style') {
        this._responseStyle = e.target.value;
      }
    });

    document.getElementById('btn-probar-ejemplo')?.addEventListener('click', () => {
      const exampleRadio = document.querySelector(`input[name="productId"][value="${EXAMPLE_PRODUCT_ID}"]`);
      exampleRadio?.click();
      document.getElementById('heading-consulta')?.focus();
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

    // ── Clarification answer form ───────────────────────────────────────────
    // Rendered dynamically by ui.renderClarificationQuestion(); delegated here
    // so the listener is active even before the element exists in the DOM.
    document.addEventListener('submit', (e) => {
      if (e.target.id === 'form-clarification-answer') {
        e.preventDefault();
        const answer = (e.target.querySelector('#input-clarification-answer')?.value || '').trim();
        this._handleClarificationSubmit(answer);
      }
    });

    // ── Confirmation confirm / cancel buttons ───────────────────────────────
    // Also rendered dynamically; use event delegation.
    document.addEventListener('click', (e) => {
      if (e.target.id === 'btn-confirm-parameters') {
        this._handleConfirmationConfirm();
      }
      if (e.target.id === 'btn-cancel-confirmation') {
        this._handleConfirmationCancel();
      }
    });

    // ── Manual fallback form ────────────────────────────────────────────────
    const formManual = document.getElementById('form-manual');
    if (formManual) {
      formManual.addEventListener('submit', (e) => {
        e.preventDefault();
        this.handleFormBasedScenario(new FormData(formManual));
      });
    }

    // ── Retry button inside the simulator error banner ──────────────────────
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
   * Handles three response shapes:
   *   1. Normal result  → present immediately
   *   2. clarificationNeeded: true → show question, re-submit with answer (Req 2.2)
   *   3. requiresConfirmation: true → show parameters, await confirm/cancel (Req 2.3)
   *
   * @param {string} query - Free text from the user
   * @param {Object} [opts={}]
   * @param {boolean} [opts.isClarificationAnswer=false] - True when the query is an
   *   answer to a clarification question (appended to the original query).
   * Requirements: RF-04, 2.2, 2.3, 2.5
   */
  async handleScenarioQuery(query, { isClarificationAnswer = false } = {}) {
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
        context: isClarificationAnswer ? (this._pendingClarificationQuery || '') : '',
        previousScenario: this._previousScenario,
      });

      // ── Requires confirmation (confidence [0.80, 0.90)) ─────────────────
      // Requirement: 2.2 / 2.3
      if (interpretation.requiresConfirmation) {
        this._setLoading(false);
        this._pendingConfirmationInterpretation = interpretation;
        this.ui.renderConfirmationRequest(
          interpretation.parameters,
          interpretation.confirmationQuestion || '¿Estos son los parámetros correctos?'
        );
        this._announce(
          'Confirmá los parámetros antes de continuar.',
          'polite'
        );
        return;
      }

      // ── Needs clarification (missingFields non-empty or low confidence) ──
      // Requirement: 2.2
      if (interpretation.clarificationNeeded) {
        this._setLoading(false);
        // Store the original query so we can send it as context on the follow-up
        this._pendingClarificationQuery = query;
        this.ui.renderClarificationQuestion(
          interpretation.clarificationQuestion ||
          interpretation.clarificationMessage ||
          'Necesito un poco más de información para entender tu pregunta.'
        );
        this._announce(
          'Se necesita información adicional. Revisá la pregunta de aclaración.',
          'polite'
        );
        return;
      }

      // ── Compare-scenarios path ───────────────────────────────────────────
      // Requirement: 4.2
      if (interpretation.intent === 'compare_scenarios') {
        this._pendingClarificationQuery = null;
        this._pendingConfirmationInterpretation = null;

        // Store a lightweight previous-scenario record for follow-up context
        this._previousScenario = {
          productId: interpretation.productId || this.currentProductId || null,
          intent: 'compare_scenarios',
        };

        this.ui.renderComparisonTable(interpretation.scenarios, interpretation.winner);

        // Show explanation/recommendation separately if present
        const explanationData = (interpretation.explanation || interpretation.recommendation)
          ? { explanation: interpretation.explanation, recommendation: interpretation.recommendation }
          : null;
        this.ui.renderExplanation(explanationData);

        this._setLoading(false);
        this.ui.focusResults();
        this._announce('Comparación de escenarios lista.', 'polite');
        return;
      }

      // ── Standard result path ─────────────────────────────────────────────
      // Clear clarification state now that we have a clean interpretation
      this._pendingClarificationQuery = null;
      this._pendingConfirmationInterpretation = null;

      // Execute the interpreted scenario deterministically
      const result = await this._executeIntent(interpretation);
      await this._presentResult(result, interpretation);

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

  async handleGuidedScenario(scenario) {
    const { type, productId, quantity, discountPercent } = scenario;
    const result = type === '2x1'
      ? await this.manualClient.simulate2x1(productId)
      : await this.manualClient.simulateDiscount(productId, discountPercent);

    await this._presentResult(result, {
      intent: type === '2x1' ? 'simulate_2x1' : 'simulate_discount',
      productId,
      quantity,
      discountPercent,
      explanation: explainGuidedResult(result, scenario, MarginWiseFormatter.formatCurrency),
    });
  }

  // ─── Quantity validation ──────────────────────────────────────────────────

  /**
   * Validate the quantity field for the given scenario type.
   * Returns the parsed integer on success, or null if validation failed.
   * Shows an inline error and does NOT throw.
   *
   * Bug fixed: multiple fields share name="quantity" across hidden/visible
   * fieldsets; FormData.get('quantity') always returns the first value in DOM
   * order (the discount field, default 1) regardless of which scenario is
   * active. We read the value directly from the specific visible input element
   * instead of relying on FormData key lookup.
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

    // Read the value from the specific input element for the active scenario.
    // This avoids the FormData.get('quantity') ambiguity where all quantity
    // fields share the same name and the browser returns the first one.
    //
    // Resolution order:
    //   1. If the element is present in the DOM, use its current .value directly.
    //      An empty value from a visible element is an error — never default silently.
    //   2. If the element is absent AND formData has an explicit 'quantity' entry,
    //      use that value and validate it normally.
    //   3. If the element is absent AND formData has no 'quantity' entry at all
    //      (e.g. a minimal test scaffold that omits the quantity field),
    //      return 1 without validation — this preserves backward compatibility
    //      for callers that only test the scenario-type logic, not quantity.
    const inputEl = document.getElementById(fieldId);
    if (!inputEl) {
      const fd_val = formData.get('quantity');
      if (fd_val === null) {
        // No DOM element and no FormData entry — silent default for headless callers
        return 1;
      }
      // FormData has an explicit entry: validate it normally below
      const raw = String(fd_val).trim();
      if (raw === '') return 1;
      const q = parseInt(raw, 10);
      if (isNaN(q) || q < 1) {
        this.ui.showError('La cantidad debe ser un número entero positivo (mínimo 1).', fieldId);
        return null;
      }
      if (scenarioType === '2x1' && q % 2 !== 0) {
        this.ui.showError('En 2x1 las unidades entregadas deben ser pares (mínimo 2).', fieldId);
        return null;
      }
      return q;
    }

    // Element present in DOM: read its value directly (corrects the FormData bug)
    const raw = inputEl.value.trim();

    // 2x1 minimum is 2; all others minimum is 1.
    const minValue = scenarioType === '2x1' ? 2 : 1;

    // Empty value is an error — never silently default to 1, as the user may
    // have intentionally cleared the field (e.g. while testing edge cases).
    if (raw === '') {
      this.ui.showError(
        scenarioType === '2x1'
          ? 'Ingresá la cantidad de unidades entregadas (mínimo 2, debe ser par).'
          : 'Ingresá la cantidad de unidades (mínimo 1).',
        fieldId
      );
      return null;
    }

    const q = parseInt(raw, 10);

    if (isNaN(q) || q < minValue || String(q) !== raw) {
      this.ui.showError(
        scenarioType === '2x1'
          ? `La cantidad debe ser un entero par (mínimo 2). Ingresaste: "${raw}".`
          : `La cantidad debe ser un número entero positivo (mínimo 1). Ingresaste: "${raw}".`,
        fieldId
      );
      return null;
    }

    if (scenarioType === '2x1' && q % 2 !== 0) {
      this.ui.showError(
        'En 2x1 las unidades entregadas deben ser pares (mínimo 2). Intentá con 2, 30, etc.',
        fieldId
      );
      return null;
    }

    this.ui.clearError(fieldId);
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
   * Stores the executed scenario parameters for context inheritance on
   * follow-up queries (Requirement 2.5).
   *
   * @param {Object} result - Result_Contract from the backend
   * @param {Object} [interpretation={}] - InterpretResult that produced this result
   * @private
   */
  async _presentResult(result, interpretation = {}) {
    this.currentResult = result;

    // ── Resolve quantity for this result ─────────────────────────────────────
    // The quantity may come from the interpretation object (NL flow, where Bedrock
    // extracted it from the query) or from the result itself (backend echoes it).
    // Falls back to null, which renderOperationTotals treats as "no totals section".
    const resolvedQuantity =
      (interpretation.quantity != null ? interpretation.quantity : null) ??
      (result.quantity != null ? result.quantity : null) ??
      null;

    // ── Resolve scenario type for the totals section ──────────────────────────
    // Try interpretation.intent first, then additionalContext.promotionType from result.
    const resolvedScenarioType = (() => {
      const intent = interpretation.intent || '';
      if (intent === 'simulate_two_for_one' || intent === 'simulate_promotion_2x1' ||
          intent === 'simulate_2x1' ||
          (result.additionalContext && result.additionalContext.promotionType === '2x1')) {
        return '2x1';
      }
      if (intent === 'simulate_discount') return 'discount';
      if (intent === 'simulate_combo') return 'combo';
      if (intent === 'calculate_target_price' || intent === 'simulate_target_margin') return 'target-margin';
      return 'discount';
    })();

    // ── Store previous scenario for follow-up context (Req 2.5) ─────────────
    this._previousScenario = {
      productId: interpretation.productId || result.productId || this.currentProductId || null,
      discountPercent: interpretation.discountPercent ?? result.discountPercent ?? null,
      quantity: resolvedQuantity,
      promotionType: interpretation.promotionType ?? result.promotionType ?? null,
    };

    // Render the numbers immediately — explanation is optional
    this.ui.renderResults(result);
    this._setLoading(false);
    this.ui.focusResults();

    // ── Operation totals for multi-unit NL scenarios (Req #6) ────────────────
    // Always call renderOperationTotals so it can hide any stale totals block
    // from a previous query. The method itself hides the section when quantity
    // is null or ≤ 1; it shows it only when quantity > 1.
    // The manual form path already calls renderOperationTotals directly in
    // handleFormBasedScenario; this covers the NL path so both flows produce
    // consistent output and no stale totals remain visible between queries.
    if (typeof this.ui.renderOperationTotals === 'function') {
      this.ui.renderOperationTotals(result, resolvedQuantity, resolvedScenarioType);
    }

    // If the backend already returned an explanation alongside the result
    // (e.g. interpretScenario includes both result and explanation in one
    // response), use it directly and skip the extra explainResult call.
    // This avoids a redundant round-trip to Bedrock for the same query.
    if (interpretation.explanation) {
      this.ui.renderExplanation({ explanation: interpretation.explanation });
      this._announce('Resultados del escenario listos.', 'polite');
      return;
    }

    // In manual mode there is no backend — do not make a network call to
    // /api/query/explain. The numeric results are always shown; the explanation
    // panel simply stays empty.
    if (this.mode === 'manual') {
      this.ui.renderExplanation(null);
      this._announce('Resultados del escenario listos.', 'polite');
      return;
    }

    // Try to get an AI explanation; degrade silently if Bedrock is unavailable
    let explanationData = null;
    try {
      const explanationResponse = await this.apiClient.explainResult(result, this._responseStyle);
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
   * Handle the user's answer to a clarification question.
   * Re-submits the original query together with the clarification answer as context.
   * Requirement: 2.2
   *
   * @param {string} answer - The user's clarification answer
   * @private
   */
  _handleClarificationSubmit(answer) {
    if (!answer) {
      this.ui.showError('Escribí tu respuesta antes de continuar.', 'input-clarification-answer');
      return;
    }

    // Build the combined query: append the answer to the original query so
    // Bedrock receives full context in one shot.
    const originalQuery = this._pendingClarificationQuery || '';
    const combinedQuery = originalQuery
      ? `${originalQuery} — ${answer}`
      : answer;

    this._pendingClarificationQuery = null;
    this.handleScenarioQuery(combinedQuery, { isClarificationAnswer: true });
  }

  /**
   * Handle user confirmation of extracted parameters.
   * Re-runs calculation using the confirmed interpretation directly.
   * Requirement: 2.3
   *
   * @private
   */
  async _handleConfirmationConfirm() {
    const interpretation = this._pendingConfirmationInterpretation;
    if (!interpretation) return;

    this._pendingConfirmationInterpretation = null;
    this._setLoading(true, 'Calculando escenario confirmado…');
    this._clearResultsError();

    try {
      const result = await this._executeIntent(interpretation);
      await this._presentResult(result, interpretation);
    } catch (err) {
      this._setLoading(false);
      console.error('[app] _handleConfirmationConfirm error:', err);
      this.ui.showResultError(
        err.message || 'No se pudo calcular el escenario. Intentá de nuevo.'
      );
    }
  }

  /**
   * Handle user cancellation of a confirmation request.
   * Clears the pending confirmation and returns to the input state.
   * Requirement: 2.3
   *
   * @private
   */
  _handleConfirmationCancel() {
    this._pendingConfirmationInterpretation = null;
    // Clear the confirmation UI by hiding the results-area clarification panel
    const panel = document.getElementById('clarification-panel');
    if (panel) panel.hidden = true;
    const confirmPanel = document.getElementById('confirmation-panel');
    if (confirmPanel) confirmPanel.hidden = true;
    this._announce('Confirmación cancelada. Podés modificar tu pregunta.', 'polite');
  }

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
