/**
 * Regression tests: quantity validation and 2x1 form flow.
 *
 * These tests cover the FormData bug where multiple fields share name="quantity"
 * across hidden/visible fieldsets. The original _validateQuantity() called
 * formData.get('quantity') which always returned the FIRST value in DOM order
 * (the discount field, default 1) regardless of which scenario was active.
 *
 * Fix: read the value directly from the specific element for the active scenario
 * (by ID) instead of relying on FormData key lookup.
 *
 * Also covers:
 *   - Per-hundred phrase for 2x1 uses transactionMetrics (operation-level values)
 *   - Acceptance case: 30 unidades, 15 promociones, ARS 37.500/40.500/−3.000
 *   - 20% discount: price ARS 2.000, Diferencia −ARS 500 in comparison table
 *
 * Does NOT require a backend or Bedrock. All calculations go through
 * ManualClient → engine.bundle.js (or the backend formulas.js directly).
 *
 * @jest-environment jsdom
 */

'use strict';

// ─── DOM scaffold that mirrors the real index.html fieldsets ────────────────
// All four quantity inputs share name="quantity" just like the real HTML.
// The active scenario's container is NOT hidden in this scaffold so that
// document.getElementById() finds the correct element.
function buildDOM(activeScenario = 'discount') {
  document.body.innerHTML = `
    <div id="product-radio-group"></div>
    <p id="error-producto" hidden></p>

    <form id="form-consulta" hidden>
      <input id="input-consulta" name="query" />
      <button id="btn-analizar" type="submit"></button>
    </form>

    <div id="fallback-notice" hidden></div>
    <div id="local-fallback-notice" hidden></div>

    <form id="form-manual">
      <input type="radio" name="scenarioType" value="discount" ${activeScenario === 'discount' ? 'checked' : ''} />
      <input type="radio" name="scenarioType" value="2x1"      ${activeScenario === '2x1' ? 'checked' : ''} />
      <input type="radio" name="scenarioType" value="combo"     ${activeScenario === 'combo' ? 'checked' : ''} />
      <input type="radio" name="scenarioType" value="target-margin" ${activeScenario === 'target-margin' ? 'checked' : ''} />

      <input id="input-descuento" name="discountPercent" value="20" />
      <input id="input-margen-objetivo" name="targetMarginPercent" value="40" />
      <input type="checkbox" name="comboProductIds" value="cafe_mediano" />
      <input type="checkbox" name="comboProductIds" value="medialuna" />

      <!-- Quantity fields — all share name="quantity", only one fieldset is visible -->
      <div id="campos-descuento"    ${activeScenario !== 'discount'      ? 'hidden' : ''}>
        <input id="input-cantidad-discount"     name="quantity" min="1"  step="1" value="1" />
      </div>
      <div id="campos-2x1"          ${activeScenario !== '2x1'           ? 'hidden' : ''}>
        <input id="input-cantidad-2x1"          name="quantity" min="2"  step="2" value="2" />
      </div>
      <div id="campos-combo"        ${activeScenario !== 'combo'         ? 'hidden' : ''}>
        <input id="input-cantidad-combo"        name="quantity" min="1"  step="1" value="1" />
      </div>
      <div id="campos-margen"       ${activeScenario !== 'target-margin' ? 'hidden' : ''}>
        <input id="input-cantidad-target-margin" name="quantity" min="1" step="1" value="1" />
      </div>

      <button type="submit" id="btn-calcular-manual">Calcular</button>
    </form>

    <section id="section-resultados" hidden></section>
    <h2 id="heading-resultados"></h2>
    <div id="clasificacion-badge"></div>
    <p id="clasificacion-label"></p>
    <p id="per-hundred-phrase"></p>
    <p id="sub-minimum-line" hidden></p>
    <div id="resultado-resumen"></div>

    <!-- comparison table cells — wrapped in a real table so jsdom doesn't move them -->
    <table id="tabla-comparacion">
      <tbody id="tabla-comparacion-body">
        <tr>
          <th>Precio de venta</th>
          <td id="base-precio">—</td>
          <td id="escenario-precio">—</td>
          <td id="delta-precio" class="delta-cell">—</td>
        </tr>
        <tr>
          <th>Costo total</th>
          <td id="base-costo">—</td>
          <td id="escenario-costo">—</td>
          <td id="delta-costo" class="delta-cell">—</td>
        </tr>
        <tr>
          <th>Ganancia por unidad</th>
          <td id="base-ganancia">—</td>
          <td id="escenario-ganancia">—</td>
          <td id="delta-ganancia" class="delta-cell">—</td>
        </tr>
        <tr>
          <th>Margen (%)</th>
          <td id="base-margen">—</td>
          <td id="escenario-margen">—</td>
          <td id="delta-margen" class="delta-cell">—</td>
        </tr>
      </tbody>
    </table>

    <!-- 2x1 details -->
    <div id="section-2x1-details" hidden>
      <dd id="2x1-operacion-ingreso">—</dd>
      <dd id="2x1-operacion-costo">—</dd>
      <dd id="2x1-operacion-ganancia">—</dd>
      <dd id="2x1-operacion-margen">—</dd>
      <dd id="2x1-por-unidad">—</dd>
    </div>

    <!-- operation totals -->
    <div id="section-operacion-completa" hidden>
      <dd id="operacion-total-ingresos">—</dd>
      <dd id="operacion-total-costos">—</dd>
      <dd id="operacion-total-ganancia">—</dd>
      <p id="operacion-comparacion-delta" hidden></p>
    </div>

    <div id="resultado-error" hidden>
      <p id="resultado-error-mensaje"></p>
      <button id="btn-reintentar"></button>
    </div>
    <div id="detalle-formula"></div>
    <div id="detalle-version"></div>
    <div id="detalle-umbral-safe"></div>
    <div id="detalle-umbral-caution"></div>
    <div id="detalle-timestamp"></div>
    <div id="response-style-container"></div>
    <section id="section-explicacion" hidden></section>
    <div id="explicacion-contenido"></div>
    <button id="btn-ver-mas-explicacion" hidden></button>
    <div id="explicacion-completa" hidden></div>
    <div id="status-announcer" class="sr-only"></div>
    <div id="error-announcer" class="sr-only"></div>
    <span id="loading-indicator" hidden></span>
  `;
}

// ─── Mock collaborators ───────────────────────────────────────────────────

function makeMockApi(overrides = {}) {
  return {
    listProducts: jest.fn().mockResolvedValue({ products: sampleProducts() }),
    calculateMargin: jest.fn().mockResolvedValue(sampleDiscountResult(0)),
    simulateDiscount: jest.fn().mockResolvedValue(sampleDiscountResult(20)),
    simulate2x1: jest.fn().mockResolvedValue(sample2x1Result()),
    simulateCombo: jest.fn().mockResolvedValue(sampleDiscountResult(0)),
    calculateTargetPrice: jest.fn().mockResolvedValue(sampleDiscountResult(0)),
    interpretScenario: jest.fn().mockResolvedValue({
      intent: 'simulate_discount',
      productId: 'cafe_mediano',
      discountPercent: 20,
      clarificationNeeded: false,
    }),
    explainResult: jest.fn().mockResolvedValue({ explanation: 'OK' }),
    checkHealth: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
}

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

function sampleProducts() {
  return [
    { productId: 'cafe_mediano', name: 'Café Mediano', price: 2500, currency: 'ARS' },
    { productId: 'medialuna', name: 'Medialunas', price: 1500, currency: 'ARS' },
    { productId: 'cortado', name: 'Cortado', price: 2000, currency: 'ARS' },
  ];
}

/** Discount scenario result for Café Mediano at 20% off */
function sampleDiscountResult(discountPercent = 20) {
  const basePrice = 2500;
  const cost = 1350;
  const baseProfit = basePrice - cost;      // 1150
  const scenarioPrice = basePrice * (1 - discountPercent / 100);  // 2000
  const scenarioProfit = scenarioPrice - cost;  // 650
  return {
    base: { price: basePrice, cost, profit: baseProfit, marginPercent: 46 },
    scenario: { price: scenarioPrice, cost, profit: scenarioProfit, marginPercent: 32.5 },
    classification: 'profitable_reduced_margin',
    delta: { profitPerUnit: scenarioProfit - baseProfit, marginPoints: -13.5 },
    formulaVersion: '1.0',
    currency: 'ARS',
  };
}

/**
 * 2x1 result for Café Mediano.
 * Engine values:
 *   base price=2500, costBase=1350
 *   operationRevenue=2500, operationCost=2700, operationProfit=-200
 *   scenario.profit = averageProfitPerUnit = -100
 *   scenario.price = 2500 (the charged price per operation)
 *   transactionMetrics: { operationRevenue:2500, operationCost:2700, operationProfit:-200 }
 */
function sample2x1Result() {
  return {
    base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
    scenario: { price: 2500, cost: 2700, profit: -100, marginPercent: -8 },
    classification: 'unprofitable',
    delta: { profitPerUnit: -1250, marginPoints: -54 },
    formulaVersion: '1.0',
    currency: 'ARS',
    additionalContext: {
      promotionType: '2x1',
      transactionMetrics: {
        unitsDelivered: 2,
        unitsCharged: 1,
        operationRevenue: 2500,
        operationCost: 2700,
        operationProfit: -200,
        operationMarginPercent: -8,
      },
    },
  };
}

// ─── App builder ──────────────────────────────────────────────────────────

function buildApp(apiOverrides = {}, uiOverrides = {}) {
  const mockApi = makeMockApi(apiOverrides);
  const mockUi = makeMockUi(uiOverrides);

  const mockManualClient = {
    listProducts: jest.fn().mockResolvedValue([]),
    calculateMargin: jest.fn().mockResolvedValue({}),
    simulateDiscount: jest.fn().mockResolvedValue({}),
    simulate2x1: jest.fn().mockResolvedValue({}),
    simulateCombo: jest.fn().mockResolvedValue({}),
    calculateTargetPrice: jest.fn().mockResolvedValue({}),
  };

  global.APIClient = jest.fn(() => mockApi);
  global.UIController = jest.fn(() => mockUi);
  global.ManualClient = jest.fn(() => mockManualClient);
  global.AccessibilityUtils = { initializeSkipLink: jest.fn(), announceToScreenReader: jest.fn() };
  global.window = global.window || {};
  global.window.APP_CONFIG = { apiBaseUrl: 'http://test-api.local' };

  jest.resetModules();
  const MarginWiseApp = require('../src/js/app.js');

  const app = new MarginWiseApp();
  app._mockApi = mockApi;
  app._mockUi = mockUi;
  return app;
}

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 1: FormData quantity bug — _validateQuantity reads the right element
// ─────────────────────────────────────────────────────────────────────────────

describe('_validateQuantity — reads the active scenario\'s element, not FormData key', () => {
  test('2x1: returns 30 when input-cantidad-2x1 has value 30', () => {
    buildDOM('2x1');
    const app = buildApp();
    // Set the 2x1 field to 30; the discount field stays at its default value of 1
    document.getElementById('input-cantidad-2x1').value = '30';
    document.getElementById('input-cantidad-discount').value = '1';

    // Build a FormData from the form — FormData.get('quantity') would return '1'
    const form = document.getElementById('form-manual');
    const fd = new FormData(form);

    // Confirm the bug trigger: FormData.get() returns the first field value
    expect(fd.get('quantity')).toBe('1');  // the bug was here

    // The fix reads from the element directly
    const qty = app._validateQuantity(fd, '2x1');
    expect(qty).toBe(30);
  });

  test('2x1: returns 2 for minimum valid value', () => {
    buildDOM('2x1');
    const app = buildApp();
    document.getElementById('input-cantidad-2x1').value = '2';
    const fd = new FormData(document.getElementById('form-manual'));
    expect(app._validateQuantity(fd, '2x1')).toBe(2);
  });

  test('2x1: rejects odd number 31 with an error message', () => {
    buildDOM('2x1');
    const app = buildApp();
    document.getElementById('input-cantidad-2x1').value = '31';
    const fd = new FormData(document.getElementById('form-manual'));
    const result = app._validateQuantity(fd, '2x1');
    expect(result).toBeNull();
    expect(app._mockUi.showError).toHaveBeenCalledWith(
      expect.stringContaining('pares'),
      'input-cantidad-2x1'
    );
  });

  test('2x1: rejects empty string — never silently defaults to 1', () => {
    buildDOM('2x1');
    const app = buildApp();
    document.getElementById('input-cantidad-2x1').value = '';
    const fd = new FormData(document.getElementById('form-manual'));
    const result = app._validateQuantity(fd, '2x1');
    expect(result).toBeNull();
    expect(app._mockUi.showError).toHaveBeenCalled();
  });

  test('2x1: rejects non-numeric string', () => {
    buildDOM('2x1');
    const app = buildApp();
    document.getElementById('input-cantidad-2x1').value = 'abc';
    const fd = new FormData(document.getElementById('form-manual'));
    expect(app._validateQuantity(fd, '2x1')).toBeNull();
  });

  test('discount: returns correct quantity from input-cantidad-discount', () => {
    buildDOM('discount');
    const app = buildApp();
    document.getElementById('input-cantidad-discount').value = '5';
    const fd = new FormData(document.getElementById('form-manual'));
    expect(app._validateQuantity(fd, 'discount')).toBe(5);
  });

  test('combo: returns correct quantity from input-cantidad-combo', () => {
    buildDOM('combo');
    const app = buildApp();
    document.getElementById('input-cantidad-combo').value = '3';
    // Discount quantity remains at default 1 — the fix must not use that
    document.getElementById('input-cantidad-discount').value = '1';
    const fd = new FormData(document.getElementById('form-manual'));
    expect(app._validateQuantity(fd, 'combo')).toBe(3);
  });

  test('target-margin: returns correct quantity from input-cantidad-target-margin', () => {
    buildDOM('target-margin');
    const app = buildApp();
    document.getElementById('input-cantidad-target-margin').value = '10';
    const fd = new FormData(document.getElementById('form-manual'));
    expect(app._validateQuantity(fd, 'target-margin')).toBe(10);
  });

  test('discount: rejects empty value — no silent default', () => {
    buildDOM('discount');
    const app = buildApp();
    document.getElementById('input-cantidad-discount').value = '';
    const fd = new FormData(document.getElementById('form-manual'));
    expect(app._validateQuantity(fd, 'discount')).toBeNull();
    expect(app._mockUi.showError).toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 2: 2x1 handleFormBasedScenario acceptance case
// ─────────────────────────────────────────────────────────────────────────────

describe('handleFormBasedScenario — 2x1 acceptance case: 30 units, Café Mediano', () => {
  test('calls simulate2x1 and renderOperationTotals with quantity=30', async () => {
    buildDOM('2x1');
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    // Set 30 in the 2x1 field (the discount field stays at 1 — the bug)
    document.getElementById('input-cantidad-2x1').value = '30';
    document.getElementById('input-cantidad-discount').value = '1';

    const form = document.getElementById('form-manual');
    const fd = new FormData(form);

    await app.handleFormBasedScenario(fd);

    expect(app._mockApi.simulate2x1).toHaveBeenCalledWith('cafe_mediano');
    expect(app._mockUi.renderResults).toHaveBeenCalled();
    // renderOperationTotals receives (result, quantity, scenarioType)
    expect(app._mockUi.renderOperationTotals).toHaveBeenCalledWith(
      expect.any(Object),
      30,
      '2x1'
    );
  });

  test('renderOperationTotals is called with quantity 2 (minimum 2x1)', async () => {
    buildDOM('2x1');
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    document.getElementById('input-cantidad-2x1').value = '2';
    const fd = new FormData(document.getElementById('form-manual'));
    await app.handleFormBasedScenario(fd);

    expect(app._mockUi.renderOperationTotals).toHaveBeenCalledWith(
      expect.any(Object),
      2,
      '2x1'
    );
  });

  test('odd quantity 31 → shows error, does NOT call simulate2x1', async () => {
    buildDOM('2x1');
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    document.getElementById('input-cantidad-2x1').value = '31';
    const fd = new FormData(document.getElementById('form-manual'));
    await app.handleFormBasedScenario(fd);

    expect(app._mockUi.showError).toHaveBeenCalled();
    expect(app._mockApi.simulate2x1).not.toHaveBeenCalled();
  });

  test('empty 2x1 quantity → shows error, does NOT call simulate2x1', async () => {
    buildDOM('2x1');
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    document.getElementById('input-cantidad-2x1').value = '';
    const fd = new FormData(document.getElementById('form-manual'));
    await app.handleFormBasedScenario(fd);

    expect(app._mockUi.showError).toHaveBeenCalled();
    expect(app._mockApi.simulate2x1).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 3: renderOperationTotals — 2x1 totals calculation
// ─────────────────────────────────────────────────────────────────────────────

describe('renderOperationTotals — 2x1 totals with transactionMetrics', () => {
  /**
   * We test UIController.renderOperationTotals() directly with a real
   * Result_Contract structure (same shape the engine emits).
   * This confirms the UI math: 30 units = 15 promotions.
   */
  let UIController;

  beforeEach(() => {
    buildDOM('2x1');

    // Inject a minimal formatter so UIController can format numbers
    global.MarginWiseFormatter = {
      formatCurrency: (v) => `$${v}`,
      formatPercent: (v) => `${v}%`,
      formatDelta: (v) => ({
        text: v > 0 ? `+${v}` : String(v),
        sign: v > 0 ? 'positive' : v < 0 ? 'negative' : 'neutral',
      }),
    };

    jest.resetModules();
    UIController = require('../src/js/ui.js');
  });

  afterEach(() => {
    delete global.MarginWiseFormatter;
  });

  test('30 units, 2x1: ingresos=37500, costos=40500, pérdida=−3000', () => {
    const ui = new UIController();
    const result = sample2x1Result();

    ui.renderOperationTotals(result, 30, '2x1');

    // section must be visible
    const section = document.getElementById('section-operacion-completa');
    expect(section.hidden).toBe(false);

    // 15 promos × 2500 = 37500
    expect(document.getElementById('operacion-total-ingresos').textContent).toBe('$37500');
    // 15 promos × 2700 = 40500
    expect(document.getElementById('operacion-total-costos').textContent).toBe('$40500');
    // 15 promos × −200 = −3000
    expect(document.getElementById('operacion-total-ganancia').textContent).toBe('$-3000');
  });

  test('section stays hidden for quantity ≤ 1', () => {
    const ui = new UIController();
    ui.renderOperationTotals(sample2x1Result(), 1, '2x1');
    expect(document.getElementById('section-operacion-completa').hidden).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 4: renderRentabilityLabels — per-hundred phrase for 2x1
// ─────────────────────────────────────────────────────────────────────────────

describe('renderRentabilityLabels — per-hundred phrase uses transactionMetrics for 2x1', () => {
  let UIController;

  beforeEach(() => {
    buildDOM('2x1');

    global.MarginWiseFormatter = {
      formatCurrency: (v) => `$${v}`,
      formatPercent: (v) => `${v}%`,
      formatDelta: (v) => ({ text: String(v), sign: v >= 0 ? 'positive' : 'negative' }),
    };

    jest.resetModules();
    UIController = require('../src/js/ui.js');
  });

  afterEach(() => {
    delete global.MarginWiseFormatter;
  });

  test('2x1 Café Mediano: phrase reads $8 pérdida per $100 (from transactionMetrics)', () => {
    const ui = new UIController();
    // transactionMetrics: operationRevenue=2500, operationProfit=-200
    // -200/2500 × 100 = -8 → "Por cada $100 cobrados, perdés $8,00."
    ui.renderRentabilityLabels(sample2x1Result());

    const phrase = document.getElementById('per-hundred-phrase').textContent;
    expect(phrase).toMatch(/perdés \$8[,.]00/);
  });

  test('discount result: phrase uses scenario.profit / scenario.price', () => {
    const ui = new UIController();
    // 20% discount: profit=650, price=2000 → 650/2000×100=32.5%
    // "Por cada $100 cobrados, ganás $32,50."
    ui.renderRentabilityLabels(sampleDiscountResult(20));

    const phrase = document.getElementById('per-hundred-phrase').textContent;
    expect(phrase).toMatch(/ganás \$32[,.]50/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 5: Discount comparison table — Diferencia column
// ─────────────────────────────────────────────────────────────────────────────

describe('renderResults — discount 20%: price drops ARS 500, Diferencia shows −500', () => {
  let UIController;

  beforeEach(() => {
    buildDOM('discount');

    global.MarginWiseFormatter = {
      formatCurrency: (v, _curr) => `$${v}`,
      formatPercent: (v, _d) => `${v}%`,
      formatDelta: (v) => ({
        text: v > 0 ? `+${v}` : String(v),
        sign: v > 0 ? 'positive' : v < 0 ? 'negative' : 'neutral',
      }),
    };

    jest.resetModules();
    UIController = require('../src/js/ui.js');
  });

  afterEach(() => {
    delete global.MarginWiseFormatter;
  });

  test('base price=$2500, scenario price=$2000, Diferencia=−500', () => {
    const ui = new UIController();
    ui.renderResults(sampleDiscountResult(20));

    expect(document.getElementById('base-precio').textContent).toBe('$2500');
    expect(document.getElementById('escenario-precio').textContent).toBe('$2000');
    // With the currency-format delta (PR#8), delta-precio shows "-$500" not "-500"
    expect(document.getElementById('delta-precio').textContent).toMatch(/^-\$?500/);
    expect(document.getElementById('delta-precio').classList).toContain('delta--negative');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 6: api.js — interpretScenario routes to /api/query/interpret
// ─────────────────────────────────────────────────────────────────────────────

describe('APIClient.interpretScenario — routes to SAM-exposed /api/query/interpret', () => {
  let APIClient;

  beforeEach(() => {
    jest.resetModules();
    APIClient = require('../src/js/api.js');
  });

  test('interpretScenario POSTs to /api/query/interpret (not /api/scenario/interpret)', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ intent: 'simulate_discount', discountPercent: 20 }),
    });

    const client = new APIClient('http://test');
    await client.interpretScenario('descuento 20%', {
      context: 'some context',
      previousScenario: null,
    });

    expect(global.fetch).toHaveBeenCalledWith(
      'http://test/api/query/interpret',
      expect.objectContaining({ method: 'POST' })
    );
  });

  test('interpretQuery also POSTs to /api/query/interpret', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ intent: 'simulate_discount' }),
    });

    const client = new APIClient('http://test');
    await client.interpretQuery('descuento 20%', {});

    expect(global.fetch).toHaveBeenCalledWith(
      'http://test/api/query/interpret',
      expect.objectContaining({ method: 'POST' })
    );
  });

  test('previousScenario is included in the request body when provided', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ intent: 'simulate_discount' }),
    });

    const client = new APIClient('http://test');
    const prevScenario = { productId: 'cafe_mediano', discountPercent: 15 };
    await client.interpretScenario('ahora 20%', { previousScenario: prevScenario });

    const callOptions = global.fetch.mock.calls[0][1];
    const body = JSON.parse(callOptions.body);
    expect(body.previousScenario).toEqual(prevScenario);
  });

  test('previousScenario is omitted from body when null', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ intent: 'simulate_discount' }),
    });

    const client = new APIClient('http://test');
    await client.interpretScenario('descuento 20%', { previousScenario: null });

    const callOptions = global.fetch.mock.calls[0][1];
    const body = JSON.parse(callOptions.body);
    expect(body).not.toHaveProperty('previousScenario');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 7: _presentResult — skips explainResult when interpretation carries explanation
// ─────────────────────────────────────────────────────────────────────────────

describe('_presentResult — no double Bedrock call when interpretation includes explanation', () => {
  beforeEach(() => {
    buildDOM('discount');
  });

  test('when interpretation has explanation, explainResult is NOT called', async () => {
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    const result = sampleDiscountResult(20);
    const interpretation = {
      productId: 'cafe_mediano',
      discountPercent: 20,
      explanation: 'El margen bajó a 32.5%.',
    };

    await app._presentResult(result, interpretation);

    expect(app._mockApi.explainResult).not.toHaveBeenCalled();
    expect(app._mockUi.renderExplanation).toHaveBeenCalledWith(
      expect.objectContaining({ explanation: 'El margen bajó a 32.5%.' })
    );
  });

  test('when interpretation has no explanation, explainResult IS called', async () => {
    const app = buildApp();
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    const result = sampleDiscountResult(20);
    const interpretation = { productId: 'cafe_mediano', discountPercent: 20 };

    await app._presentResult(result, interpretation);

    expect(app._mockApi.explainResult).toHaveBeenCalledTimes(1);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 8: Issue #6 scenario — 20% discount, 30 units, expected totals
// ─────────────────────────────────────────────────────────────────────────────
// Verifies the numerical contract:
//   price=2000, cost=1350, profit=650 per unit
//   30 units → revenue=60000, cost=40500, ganancia=19500
//
// This test uses fake result objects matching the shape the engine/handler emits.
// A live Bedrock/Amplify test requires deployment access (pending).

describe('Issue #6: "20% de descuento, café mediano, 30 unidades" — deterministic totals', () => {
  let UIController;

  beforeEach(() => {
    buildDOM('discount');

    global.MarginWiseFormatter = {
      formatCurrency: (v, _c) => `$${v}`,
      formatPercent: (v) => `${v}%`,
      formatDelta: (v) => ({
        text: v > 0 ? `+${v}` : String(v),
        sign: v > 0 ? 'positive' : v < 0 ? 'negative' : 'neutral',
      }),
    };

    jest.resetModules();
    UIController = require('../src/js/ui.js');
  });

  afterEach(() => {
    delete global.MarginWiseFormatter;
  });

  test('per-unit values: price=2000, cost=1350, profit=650', () => {
    const ui = new UIController();
    const result = sampleDiscountResult(20);
    ui.renderResults(result);

    // scenario.price = 2500*(1-0.20) = 2000
    expect(document.getElementById('escenario-precio').textContent).toBe('$2000');
    // cost unchanged = 1350
    expect(document.getElementById('escenario-costo').textContent).toBe('$1350');
    // profit = 2000-1350 = 650
    expect(document.getElementById('escenario-ganancia').textContent).toBe('$650');
  });

  test('30-unit totals: ingresos=60000, costos=40500, ganancia=19500', () => {
    const ui = new UIController();
    const result = sampleDiscountResult(20);
    ui.renderOperationTotals(result, 30, 'discount');

    expect(document.getElementById('operacion-total-ingresos').textContent).toBe('$60000');
    expect(document.getElementById('operacion-total-costos').textContent).toBe('$40500');
    expect(document.getElementById('operacion-total-ganancia').textContent).toBe('$19500');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SUITE 9: Fase 2 — Regresión de visibilidad de totales entre consultas NL
//
// Verifica que después de dos llamadas a handleScenarioQuery:
//   Consulta 1: 20% descuento, café mediano, 30 unidades
//     → section-operacion-completa visible, ingresos=$60000, costos=$40500, ganancia=$19500
//   Consulta 2: 10% descuento, café mediano, sin cantidad
//     → precio escenario=$2250, section-operacion-completa hidden
//
// Usa UIController real (no mock) + MarginWiseApp con interpretScenario mock
// que devuelve el formato real del handler (interpretation + result + quantity?).
// No llama directamente a renderOperationTotals.
// ─────────────────────────────────────────────────────────────────────────────

describe('Fase 2 regresión — visibilidad de totales entre consultas NL', () => {
  let UIControllerReal;
  let MarginWiseAppReal;

  /**
   * Result_Contract para Café Mediano con 20% de descuento.
   * precio=2000, costo=1350, ganancia=650
   */
  function result20Percent() {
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
   * Result_Contract para Café Mediano con 10% de descuento.
   * precio=2250, costo=1350, ganancia=900
   */
  function result10Percent() {
    return {
      base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
      scenario: { price: 2250, cost: 1350, profit: 900, marginPercent: 40 },
      classification: 'profitable',
      delta: { profitPerUnit: -250, marginPoints: -6 },
      formulaVersion: '1.0',
      currency: 'ARS',
    };
  }

  /**
   * Formato real del handler para la consulta 1 (con quantity=30).
   */
  function handlerResponse30() {
    return {
      interpretation: {
        intent: 'simulate_discount',
        confidence: 0.95,
        clarificationNeeded: false,
      },
      result: result20Percent(),
      quantity: 30,
      explanation: 'El margen bajó de 46 % a 32.5 % con el descuento del 20 %.',
    };
  }

  /**
   * Formato real del handler para la consulta 2 (sin quantity).
   */
  function handlerResponseNoQty() {
    return {
      interpretation: {
        intent: 'simulate_discount',
        confidence: 0.95,
        clarificationNeeded: false,
      },
      result: result10Percent(),
      // quantity ausente — el handler no lo incluye cuando Bedrock no lo extrajo
      explanation: 'Con 10% de descuento el margen se mantiene en 40 %.',
    };
  }

  beforeEach(() => {
    buildDOM('discount');

    // Formatter real de es-AR para UIController
    global.MarginWiseFormatter = {
      formatCurrency: (v, _c) => `$${v}`,
      formatPercent: (v) => `${v}%`,
      formatDelta: (v) => ({
        text: v > 0 ? `+${v}` : String(v),
        sign: v > 0 ? 'positive' : v < 0 ? 'negative' : 'neutral',
      }),
    };

    jest.resetModules();
    UIControllerReal = require('../src/js/ui.js');
    MarginWiseAppReal = require('../src/js/app.js');
  });

  afterEach(() => {
    delete global.MarginWiseFormatter;
  });

  /**
   * Construye una app con UIController real y mock de API.
   * interpretScenario mock se configura por consulta.
   */
  function buildAppWithRealUI(interpretScenarioMock) {
    const mockApi = {
      listProducts: jest.fn().mockResolvedValue({ products: sampleProducts() }),
      interpretScenario: interpretScenarioMock,
      explainResult: jest.fn().mockResolvedValue({ explanation: 'OK' }),
      checkHealth: jest.fn().mockResolvedValue(true),
    };

    const mockManualClient = {
      listProducts: jest.fn().mockResolvedValue([]),
      calculateMargin: jest.fn().mockResolvedValue({}),
      simulateDiscount: jest.fn().mockResolvedValue({}),
      simulate2x1: jest.fn().mockResolvedValue({}),
      simulateCombo: jest.fn().mockResolvedValue({}),
      calculateTargetPrice: jest.fn().mockResolvedValue({}),
    };

    global.APIClient = jest.fn(() => mockApi);
    global.UIController = UIControllerReal;  // ← UIController real, no mock
    global.ManualClient = jest.fn(() => mockManualClient);
    global.AccessibilityUtils = {
      initializeSkipLink: jest.fn(),
      announceToScreenReader: jest.fn(),
    };
    global.window = global.window || {};
    global.window.APP_CONFIG = { apiBaseUrl: 'http://test-api.local' };

    jest.resetModules();
    const App = require('../src/js/app.js');
    const app = new App();
    app._mockApi = mockApi;
    return app;
  }

  test('consulta 1 (20% + 30u): totales visibles con ingresos=$60000, costos=$40500, ganancia=$19500', async () => {
    const app = buildAppWithRealUI(
      jest.fn().mockResolvedValue(handlerResponse30())
    );
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    await app.handleScenarioQuery('¿Qué pasa si hago un 20 % de descuento al café mediano y vendo 30 unidades?');

    const section = document.getElementById('section-operacion-completa');
    expect(section.hidden).toBe(false);
    // 30 unidades × 2000 = 60000
    expect(document.getElementById('operacion-total-ingresos').textContent).toBe('$60000');
    // 30 unidades × 1350 = 40500
    expect(document.getElementById('operacion-total-costos').textContent).toBe('$40500');
    // 30 unidades × 650 = 19500
    expect(document.getElementById('operacion-total-ganancia').textContent).toBe('$19500');
  });

  test('consulta 2 (10% sin cantidad): precio=$2250 y bloque de totales oculto', async () => {
    // Dos llamadas: primero con 30 unidades (bloque visible), luego sin cantidad (debe ocultarse)
    let callCount = 0;
    const interpretMock = jest.fn().mockImplementation(() => {
      callCount++;
      return Promise.resolve(callCount === 1 ? handlerResponse30() : handlerResponseNoQty());
    });

    const app = buildAppWithRealUI(interpretMock);
    await app.loadProducts();
    app.handleProductSelect('cafe_mediano');

    // Primera consulta: bloque de totales se muestra
    await app.handleScenarioQuery('¿Qué pasa si hago un 20 % de descuento al café mediano y vendo 30 unidades?');
    expect(document.getElementById('section-operacion-completa').hidden).toBe(false);

    // Segunda consulta: sin cantidad → el bloque debe quedar oculto
    await app.handleScenarioQuery('¿Qué pasa con un descuento del 10 % para el café mediano?');

    // Precio de escenario actualizado
    expect(document.getElementById('escenario-precio').textContent).toBe('$2250');
    // El bloque de totales debe estar oculto
    expect(document.getElementById('section-operacion-completa').hidden).toBe(true);
  });
});
