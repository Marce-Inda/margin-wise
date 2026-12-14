/**
 * Tests for frontend/src/js/app.js — MarginWiseApp orchestration layer.
 *
 * Requirements: RF-01, RF-04, RF-05, RNF-04
 *
 * Strategy:
 *  - Use jsdom so document.getElementById and event dispatch work.
 *  - Inject mock APIClient, UIController, and AccessibilityUtils as globals
 *    before requiring app.js (which reads those globals on construction).
 *  - Tests verify high-level orchestration: state changes, the right API
 *    methods called, the right UI methods called, and graceful degradation.
 *
 * @jest-environment jsdom
 */

'use strict';

// ─── Minimal DOM scaffold matching index.html element IDs ─────────────────
beforeEach(() => {
  document.body.innerHTML = `
    <div id="product-radio-group"></div>
    <p id="error-producto" hidden></p>
    <form id="form-consulta">
      <input id="input-consulta" name="query" />
      <button id="btn-analizar" type="submit"></button>
      <div id="clarification-panel" hidden>
        <p id="clarification-message"></p>
        <ul id="clarification-prompts"></ul>
      </div>
    </form>
    <div id="fallback-notice" hidden></div>
    <form id="form-manual">
      <input type="radio" name="scenarioType" value="discount" checked />
      <input type="radio" name="scenarioType" value="2x1" />
      <input type="radio" name="scenarioType" value="combo" />
      <input type="radio" name="scenarioType" value="target-margin" />
      <input id="input-descuento" name="discountPercent" />
      <input id="input-margen-objetivo" name="targetMarginPercent" />
      <input type="checkbox" name="comboProductIds" value="cafe_mediano" />
      <input type="checkbox" name="comboProductIds" value="medialuna" checked />
      <input id="input-descuento-combo" name="comboDiscountPercent" />
      <div id="campos-descuento"></div>
      <div id="campos-2x1" hidden></div>
      <div id="campos-combo" hidden></div>
      <div id="campos-margen" hidden></div>
    </form>
    <section id="section-resultados" hidden></section>
    <h2 id="heading-resultados"></h2>
    <div id="clasificacion-badge"></div>
    <div id="resultado-resumen"></div>
    <div id="resultado-error" hidden>
      <p id="resultado-error-mensaje"></p>
      <button id="btn-reintentar"></button>
    </div>
    <div id="status-announcer" class="sr-only"></div>
    <div id="error-announcer" class="sr-only"></div>
    <span id="loading-indicator" hidden></span>
  `;
});

// ─── Mock collaborators ───────────────────────────────────────────────────

/** Build a fresh mock APIClient for each test. */
function makeMockApi(overrides = {}) {
  return {
    listProducts: jest.fn().mockResolvedValue({ products: sampleProducts() }),
    calculateMargin: jest.fn().mockResolvedValue(sampleResult()),
    simulateDiscount: jest.fn().mockResolvedValue(sampleResult()),
    simulate2x1: jest.fn().mockResolvedValue(sampleResult()),
    simulateCombo: jest.fn().mockResolvedValue(sampleResult()),
    calculateTargetPrice: jest.fn().mockResolvedValue(sampleResult()),
    interpretScenario: jest.fn().mockResolvedValue({
      intent: 'simulate_discount',
      productId: 'cafe_mediano',
      discountPercent: 20,
      clarificationNeeded: false,
    }),
    explainResult: jest.fn().mockResolvedValue({ explanation: 'Buen margen.' }),
    checkHealth: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
}

/** Build a fresh mock UIController. */
function makeMockUi(overrides = {}) {
  return {
    renderProductSelector: jest.fn(),
    renderResults: jest.fn(),
    renderClassificationBadge: jest.fn(),
    renderComparisonTable: jest.fn(),
    renderExplanation: jest.fn(),
    showFormFallback: jest.fn(),
    showError: jest.fn(),
    clearError: jest.fn(),
    focusResults: jest.fn(),
    setLoading: jest.fn(),
    showResultError: jest.fn(),
    renderClarificationQuestion: jest.fn(),
    renderConfirmationRequest: jest.fn(),
    showLocalFallbackNotice: jest.fn(),
    renderResponseStylePicker: jest.fn(),
    renderOperationTotals: jest.fn(),
    ...overrides,
  };
}

/** Minimal AccessibilityUtils mock. */
const mockA11y = {
  initializeSkipLink: jest.fn(),
  announceToScreenReader: jest.fn(),
};

/** Three demo products. */
function sampleProducts() {
  return [
    { productId: 'cafe_mediano', name: 'Café Mediano', price: 2500, currency: 'ARS' },
    { productId: 'medialuna', name: 'Medialunas', price: 1500, currency: 'ARS' },
    { productId: 'cortado', name: 'Cortado', price: 2000, currency: 'ARS' },
  ];
}

/** Minimal Result_Contract. */
function sampleResult() {
  return {
    base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
    scenario: { price: 2000, cost: 1350, profit: 650, marginPercent: 32.5 },
    classification: 'profitable_reduced_margin',
    delta: { profitPerUnit: -500, marginPoints: -13.5 },
    formulaVersion: '1.0',
  };
}

// ─── Helpers ─────────────────────────────────────────────────────────────

/**
 * Build a MarginWiseApp instance with injected mocks.
 * We override the collaborators after construction to avoid running any
 * real logic (the constructor only assigns properties).
 */
function buildApp(apiOverrides = {}, uiOverrides = {}) {
  const mockApi = makeMockApi(apiOverrides);
  const mockUi = makeMockUi(uiOverrides);

  // Mock ManualClient so app.js constructor doesn't fail
  const mockManualClient = {
    listProducts: jest.fn().mockResolvedValue([]),
    calculateMargin: jest.fn().mockResolvedValue({}),
    simulateDiscount: jest.fn().mockResolvedValue({}),
    simulate2x1: jest.fn().mockResolvedValue({}),
    simulateCombo: jest.fn().mockResolvedValue({}),
    calculateTargetPrice: jest.fn().mockResolvedValue({}),
  };

  // Inject globals so the constructor resolves them
  global.APIClient = jest.fn(() => mockApi);
  global.UIController = jest.fn(() => mockUi);
  global.ManualClient = jest.fn(() => mockManualClient);
  global.AccessibilityUtils = mockA11y;

  // Set apiBaseUrl so app enters AWS mode (activeClient === apiClient)
  // This keeps existing tests working without modification.
  global.window = global.window || {};
  global.window.APP_CONFIG = { apiBaseUrl: 'http://test-api.local' };

  // Re-require the module so the class definition picks up fresh globals
  jest.resetModules();
  const MarginWiseApp = require('../src/js/app.js');

  const app = new MarginWiseApp();
  // Expose the mocks for assertion
  app._mockApi = mockApi;
  app._mockUi = mockUi;
  return app;
}

// ─── Tests ────────────────────────────────────────────────────────────────

describe('MarginWiseApp.loadProducts()', () => {
  test('calls apiClient.listProducts() and renders the selector', async () => {
    const app = buildApp();
    // init() has already called loadProducts() once during module bootstrap;
    // calling it again here exercises the method directly.
    app._mockApi.listProducts.mockClear();
    app._mockUi.renderProductSelector.mockClear();

    await app.loadProducts();

    expect(app._mockApi.listProducts).toHaveBeenCalledTimes(1);
    expect(app._mockUi.renderProductSelector).toHaveBeenCalledWith(sampleProducts());
  });

  test('falls back to local JSON when API fails', async () => {
    // Stub fetch to return fallback data
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ products: sampleProducts() }),
    });

    const app = buildApp({
      listProducts: jest.fn().mockRejectedValue(new Error('Network error')),
    });

    await app.loadProducts();

    expect(global.fetch).toHaveBeenCalledWith('data/products.json');
    expect(app._mockUi.renderProductSelector).toHaveBeenCalled();
  });

  test('shows error when both API and fallback fail', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('fetch failed'));

    const app = buildApp({
      listProducts: jest.fn().mockRejectedValue(new Error('API down')),
    });

    await app.loadProducts();

    expect(app._mockUi.showError).toHaveBeenCalled();
  });

  test('stores loaded products on the instance', async () => {
    const app = buildApp();
    await app.loadProducts();
    expect(app.products).toHaveLength(3);
  });
});

describe('MarginWiseApp.handleProductSelect()', () => {
  test('sets currentProductId for a known product', async () => {
    const app = buildApp();
    await app.loadProducts();

    app.handleProductSelect('cafe_mediano');

    expect(app.currentProductId).toBe('cafe_mediano');
  });

  test('enables the query input after a product is chosen', async () => {
    const app = buildApp();
    await app.loadProducts();

    const input = document.getElementById('input-consulta');
    input.disabled = true;

    app.handleProductSelect('cafe_mediano');

    expect(input.disabled).toBe(false);
  });

  test('ignores unknown productIds without throwing', async () => {
    const app = buildApp();
    await app.loadProducts();

    expect(() => app.handleProductSelect('unknown_id')).not.toThrow();
    expect(app.currentProductId).toBeNull();
  });
});

describe('MarginWiseApp.handleScenarioQuery()', () => {
  test('shows error when no product is selected', async () => {
    const app = buildApp();
    await app.loadProducts();
    // Do NOT call handleProductSelect

    await app.handleScenarioQuery('descuento 20%');

    expect(app._mockUi.showError).toHaveBeenCalled();
    expect(app._mockApi.interpretScenario).not.toHaveBeenCalled();
  });

  test('shows field error when query is empty', async () => {
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('');

    expect(app._mockUi.showError).toHaveBeenCalledWith(
      expect.any(String),
      'input-consulta'
    );
  });

  test('calls interpretScenario with the query and conversation context', async () => {
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('descuento del 20%');

    expect(app._mockApi.interpretScenario).toHaveBeenCalledWith(
      'descuento del 20%',
      { context: '', previousScenario: null }
    );
  });

  test('renders results after a successful interpretation', async () => {
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('descuento del 20%');

    expect(app._mockUi.renderResults).toHaveBeenCalledWith(sampleResult());
  });

  test('falls back to form when Bedrock returns 503', async () => {
    const bedrockError = new Error('Bedrock unavailable');
    bedrockError.type = 'BedrockError';
    bedrockError.status = 503;

    const app = buildApp({
      interpretScenario: jest.fn().mockRejectedValue(bedrockError),
    });
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('cualquier pregunta');

    expect(app._mockUi.showFormFallback).toHaveBeenCalledTimes(1);
    expect(app._mockUi.renderResults).not.toHaveBeenCalled();
  });

  test('shows result error for non-Bedrock API failures', async () => {
    const apiError = new Error('Internal server error');
    apiError.status = 500;

    const app = buildApp({
      interpretScenario: jest.fn().mockRejectedValue(apiError),
    });
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('cualquier pregunta');

    expect(app._mockUi.showResultError).toHaveBeenCalled();
    expect(app._mockUi.showFormFallback).not.toHaveBeenCalled();
  });

  test('renders results even when explainResult fails', async () => {
    const app = buildApp({
      explainResult: jest.fn().mockRejectedValue(new Error('Bedrock down')),
    });
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('descuento');

    // renderResults should still have been called
    expect(app._mockUi.renderResults).toHaveBeenCalled();
  });

  test('shows clarification question when Bedrock needs more info', async () => {
    const app = buildApp({
      interpretScenario: jest.fn().mockResolvedValue({
        intent: null,
        clarificationNeeded: true,
        clarificationQuestion: '¿Qué porcentaje?',
        clarificationMessage: '¿Qué porcentaje?',
        clarificationPrompts: ['¿10%?', '¿20%?'],
      }),
    });
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('hacé algo con el café');

    // The new flow delegates rendering to ui.renderClarificationQuestion
    expect(app._mockUi.renderClarificationQuestion).toHaveBeenCalledWith('¿Qué porcentaje?');
    expect(app._mockUi.renderResults).not.toHaveBeenCalled();
  });
});

describe('MarginWiseApp.handleFormBasedScenario()', () => {
  test('shows error when no product is selected', async () => {
    const app = buildApp();
    await app.loadProducts();

    const fd = new FormData();
    fd.append('scenarioType', 'discount');
    fd.append('discountPercent', '20');

    await app.handleFormBasedScenario(fd);

    expect(app._mockUi.showError).toHaveBeenCalled();
    expect(app._mockApi.simulateDiscount).not.toHaveBeenCalled();
  });

  test('calls simulateDiscount for discount scenario', async () => {
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    const fd = new FormData();
    fd.append('scenarioType', 'discount');
    fd.append('discountPercent', '20');

    await app.handleFormBasedScenario(fd);

    expect(app._mockApi.simulateDiscount).toHaveBeenCalledWith('cafe_mediano', 20);
    expect(app._mockUi.renderResults).toHaveBeenCalled();
  });

  test('calls simulate2x1 for 2x1 scenario', async () => {
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    const fd = new FormData();
    fd.append('scenarioType', '2x1');

    await app.handleFormBasedScenario(fd);

    expect(app._mockApi.simulate2x1).toHaveBeenCalledWith('cafe_mediano');
    expect(app._mockUi.renderResults).toHaveBeenCalled();
  });

  test('calls calculateTargetPrice for target-margin scenario', async () => {
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    const fd = new FormData();
    fd.append('scenarioType', 'target-margin');
    fd.append('targetMarginPercent', '40');

    await app.handleFormBasedScenario(fd);

    expect(app._mockApi.calculateTargetPrice).toHaveBeenCalledWith('cafe_mediano', 40);
    expect(app._mockUi.renderResults).toHaveBeenCalled();
  });

  test('shows error for invalid discount value', async () => {
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    const fd = new FormData();
    fd.append('scenarioType', 'discount');
    fd.append('discountPercent', '999'); // out of range

    await app.handleFormBasedScenario(fd);

    expect(app._mockUi.showResultError).toHaveBeenCalled();
    expect(app._mockApi.simulateDiscount).not.toHaveBeenCalled();
  });

  test('shows error for combo with fewer than 2 products', async () => {
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    const fd = new FormData();
    fd.append('scenarioType', 'combo');
    fd.append('comboProductIds', 'cafe_mediano'); // only 1 product

    await app.handleFormBasedScenario(fd);

    expect(app._mockUi.showResultError).toHaveBeenCalled();
    expect(app._mockApi.simulateCombo).not.toHaveBeenCalled();
  });

  test('calls simulateCombo with product IDs and discount', async () => {
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    const fd = new FormData();
    fd.append('scenarioType', 'combo');
    fd.append('comboProductIds', 'cafe_mediano');
    fd.append('comboProductIds', 'medialuna');
    fd.append('comboDiscountPercent', '10');

    await app.handleFormBasedScenario(fd);

    expect(app._mockApi.simulateCombo).toHaveBeenCalledWith(
      ['cafe_mediano', 'medialuna'],
      [],
      10
    );
  });
});

describe('MarginWiseApp loading state', () => {
  test('setLoading(true) calls ui.setLoading(true)', async () => {
    const app = buildApp();
    await app.loadProducts();

    app._setLoading(true, 'Calculando…');

    expect(app._mockUi.setLoading).toHaveBeenCalledWith(true);
    expect(app.isLoading).toBe(true);
  });

  test('setLoading(false) calls ui.setLoading(false)', async () => {
    const app = buildApp();
    await app.loadProducts();

    app._setLoading(false);

    expect(app._mockUi.setLoading).toHaveBeenCalledWith(false);
    expect(app.isLoading).toBe(false);
  });

  test('isLoading is false after a successful query', async () => {
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('descuento 20%');

    expect(app.isLoading).toBe(false);
  });

  test('isLoading is false even after a failed query', async () => {
    const app = buildApp({
      interpretScenario: jest.fn().mockRejectedValue(new Error('fail')),
    });
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('cualquier');

    expect(app.isLoading).toBe(false);
  });
});

describe('MarginWiseApp.init()', () => {
  test('initializes skip link and loads products', async () => {
    const app = buildApp();
    await app.init();

    expect(global.AccessibilityUtils.initializeSkipLink).toHaveBeenCalled();
    expect(app._mockApi.listProducts).toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE: Issue #6 — NL flow with quantity: handleScenarioQuery uses the real
//        handler response format and renders renderOperationTotals
// ─────────────────────────────────────────────────────────────────────────────
//
// The interpretScenario handler returns:
//   { interpretation: { intent, confidence, clarificationNeeded },
//     result: Result_Contract,
//     explanation?: string }
//
// When the handler response includes a quantity at the top level (from Bedrock
// intent extraction), _presentResult must call renderOperationTotals with that
// quantity so the totals section shows the same values as the manual-form path.
//
// Numerical contract for Café Mediano, 20% discount, 30 units:
//   price=2000, cost=1350, profit=650 per unit
//   30 units → revenue=60000, cost=40500, ganancia=19500

describe('handleScenarioQuery — #6 NL volume flow: quantity from handler response', () => {
  /**
   * Result_Contract for Café Mediano at 20% discount.
   * price=2500*(1-0.20)=2000, cost=1350, profit=650
   */
  function discountResult20() {
    return {
      base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
      scenario: { price: 2000, cost: 1350, profit: 650, marginPercent: 32.5 },
      classification: 'profitable_reduced_margin',
      delta: { profitPerUnit: -500, marginPoints: -13.5 },
      formulaVersion: '1.0',
      currency: 'ARS',
    };
  }

  /**
   * This is the shape interpretScenarioHandler returns in production:
   *   { interpretation: {...}, result: Result_Contract, explanation?: string }
   *
   * The frontend reads interpretation.result via _executeIntent (which checks
   * interpretation.result first), and reads interpretation.quantity from the
   * top-level of the returned object.
   *
   * The handler stores quantity inside the `interpretation` metadata block.
   * The frontend's _presentResult reads interpretation.quantity (the outer object).
   * So we put quantity at the top level of the mock response.
   */
  function handlerResponse(quantity = 30) {
    return {
      // metadata block — mirrors interpretationBlock in the handler
      interpretation: {
        intent: 'simulate_discount',
        confidence: 0.95,
        clarificationNeeded: false,
      },
      // resolved result from calculateMarginHandler
      result: discountResult20(),
      // quantity extracted by Bedrock — stored at the response root so the
      // frontend can access it as interpretation.quantity (the whole response
      // object is what the frontend receives as "interpretation")
      quantity,
      // explanation bundled in the same response (no second Bedrock call needed)
      explanation: 'El margen bajó de 46 % a 32.5 % con el descuento del 20 %.',
    };
  }

  test('_executeIntent uses result embedded in the response without a second API call', async () => {
    const app = buildApp({
      interpretScenario: jest.fn().mockResolvedValue(handlerResponse(30)),
      simulateDiscount: jest.fn(),
    });
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('20% de descuento al café mediano con 30 unidades');

    // Because interpretation.result is present, simulateDiscount must NOT be called
    expect(app._mockApi.simulateDiscount).not.toHaveBeenCalled();
    expect(app._mockUi.renderResults).toHaveBeenCalledWith(discountResult20());
  });

  test('renderOperationTotals is called with quantity=30 for the NL path', async () => {
    const app = buildApp({
      interpretScenario: jest.fn().mockResolvedValue(handlerResponse(30)),
    });
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('20% de descuento al café mediano con 30 unidades');

    expect(app._mockUi.renderOperationTotals).toHaveBeenCalledWith(
      discountResult20(),
      30,
      'discount'
    );
  });

  test('explanation bundled in handler response is used directly — explainResult not called', async () => {
    const app = buildApp({
      interpretScenario: jest.fn().mockResolvedValue(handlerResponse(30)),
    });
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('20% de descuento al café mediano con 30 unidades');

    expect(app._mockApi.explainResult).not.toHaveBeenCalled();
    expect(app._mockUi.renderExplanation).toHaveBeenCalledWith(
      expect.objectContaining({ explanation: 'El margen bajó de 46 % a 32.5 % con el descuento del 20 %.' })
    );
  });

  test('without bundled explanation and quantity=1, renderOperationTotals is called with quantity=1 (hides block)', async () => {
    // quantity=1 → renderOperationTotals is called but hides the section
    // This prevents stale totals from a previous query from remaining visible.
    const responseNoQuantity = {
      interpretation: { intent: 'simulate_discount', confidence: 0.95, clarificationNeeded: false },
      result: discountResult20(),
      quantity: 1,
    };
    const app = buildApp({
      interpretScenario: jest.fn().mockResolvedValue(responseNoQuantity),
    });
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('20% de descuento');

    // Called with quantity=1 so renderOperationTotals can hide the block
    expect(app._mockUi.renderOperationTotals).toHaveBeenCalledWith(
      discountResult20(),
      1,
      'discount'
    );
  });

  test('without quantity in response, renderOperationTotals is called with null (hides block)', async () => {
    const responseNoQuantity = {
      interpretation: { intent: 'simulate_discount', confidence: 0.95, clarificationNeeded: false },
      result: discountResult20(),
      // no quantity field
    };
    const app = buildApp({
      interpretScenario: jest.fn().mockResolvedValue(responseNoQuantity),
    });
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('20% de descuento');

    // Called with null so renderOperationTotals hides any stale block
    expect(app._mockUi.renderOperationTotals).toHaveBeenCalledWith(
      discountResult20(),
      null,
      'discount'
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE: Pendiente #2 — Manual mode does not call /api/query/explain
// ─────────────────────────────────────────────────────────────────────────────

describe('_presentResult — manual mode: no call to explainResult', () => {
  /**
   * Build an app in MANUAL mode (no APP_CONFIG.apiBaseUrl).
   */
  function buildManualApp(apiOverrides = {}, uiOverrides = {}) {
    const mockApi = makeMockApi(apiOverrides);
    const mockUi = makeMockUi(uiOverrides);

    const mockManualClient = {
      listProducts: jest.fn().mockResolvedValue(sampleProducts()),
      calculateMargin: jest.fn().mockResolvedValue(sampleResult()),
      simulateDiscount: jest.fn().mockResolvedValue(sampleResult()),
      simulate2x1: jest.fn().mockResolvedValue(sampleResult()),
      simulateCombo: jest.fn().mockResolvedValue(sampleResult()),
      calculateTargetPrice: jest.fn().mockResolvedValue(sampleResult()),
    };

    global.APIClient = jest.fn(() => mockApi);
    global.UIController = jest.fn(() => mockUi);
    global.ManualClient = jest.fn(() => mockManualClient);
    global.AccessibilityUtils = { initializeSkipLink: jest.fn(), announceToScreenReader: jest.fn() };

    // No apiBaseUrl → manual mode
    global.window = global.window || {};
    global.window.APP_CONFIG = {};

    jest.resetModules();
    const MarginWiseApp = require('../src/js/app.js');

    const app = new MarginWiseApp();
    app._mockApi = mockApi;
    app._mockUi = mockUi;
    app._mockManualClient = mockManualClient;
    return app;
  }

  test('app.mode is "manual" when no apiBaseUrl is configured', () => {
    const app = buildManualApp();
    expect(app.mode).toBe('manual');
  });

  test('explainResult is NOT called in manual mode after a form-based scenario', async () => {
    // The DOM needs quantity fields for _validateQuantity
    document.body.innerHTML += `
      <div id="campos-descuento">
        <input id="input-cantidad-discount" name="quantity" value="1" />
      </div>
    `;

    const app = buildManualApp();
    // Populate the product list from manualClient
    app.products = sampleProducts();
    app.handleProductSelect('cafe_mediano');

    const fd = new FormData();
    fd.append('scenarioType', 'discount');
    fd.append('discountPercent', '20');

    await app.handleFormBasedScenario(fd);

    expect(app._mockApi.explainResult).not.toHaveBeenCalled();
  });

  test('explainResult is NOT called in manual mode via _presentResult', async () => {
    const app = buildManualApp();
    app.products = sampleProducts();
    app.currentProductId = 'cafe_mediano';

    await app._presentResult(sampleResult(), {
      intent: 'simulate_discount',
      discountPercent: 20,
    });

    expect(app._mockApi.explainResult).not.toHaveBeenCalled();
  });

  test('2x1 with 30 units in manual mode uses only local resources', async () => {
    // Build DOM with 2x1 quantity field
    document.body.innerHTML += `
      <div id="campos-2x1">
        <input id="input-cantidad-2x1" name="quantity" value="30" />
      </div>
    `;
    // Quantity discount field must also exist (for _validateQuantity fallback)
    if (!document.getElementById('input-cantidad-discount')) {
      document.body.innerHTML += `
        <div id="campos-descuento">
          <input id="input-cantidad-discount" name="quantity" value="1" />
        </div>
      `;
    }

    const app = buildManualApp();
    app.products = sampleProducts();
    app.handleProductSelect('cafe_mediano');

    const fd = new FormData();
    fd.append('scenarioType', '2x1');

    await app.handleFormBasedScenario(fd);

    // Uses ManualClient, not APIClient
    expect(app._mockManualClient.simulate2x1).toHaveBeenCalledWith('cafe_mediano');
    // No network calls to explain endpoint
    expect(app._mockApi.explainResult).not.toHaveBeenCalled();
    // Results are rendered
    expect(app._mockUi.renderResults).toHaveBeenCalled();
    // Totals are rendered for 30 units
    expect(app._mockUi.renderOperationTotals).toHaveBeenCalledWith(
      expect.any(Object),
      30,
      '2x1'
    );
  });
});
