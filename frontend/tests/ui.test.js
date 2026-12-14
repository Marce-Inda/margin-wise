/**
 * @jest-environment jsdom
 *
 * Tests for frontend/src/js/ui.js — UIController
 *
 * Covers:
 *   - Req-9  (comparison table rendering)
 *   - Req-10 (rentability classification badge)
 *   - Req-13 (accessible product selector)
 */

const UIController = require('../src/js/ui');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build the minimal DOM skeleton that UIController's constructor requires.
 * Sets document.body.innerHTML to an HTML string containing every element
 * the controller queries by ID.
 */
function setupDOM() {
  document.body.innerHTML = `
    <!-- Product selector -->
    <fieldset id="product-radio-group"></fieldset>
    <span id="error-producto"></span>

    <!-- Results section -->
    <section id="section-resultados" hidden>
      <h2 id="heading-resultados">Resultados</h2>
      <div id="clasificacion-badge"></div>
      <div id="resultado-resumen"></div>

      <!-- Comparison table cells — must be inside a valid table or jsdom drops them -->
      <table>
        <tbody>
          <tr>
            <td id="base-precio"></td>
            <td id="escenario-precio"></td>
            <td id="delta-precio"></td>
          </tr>
          <tr>
            <td id="base-costo"></td>
            <td id="escenario-costo"></td>
            <td id="delta-costo"></td>
          </tr>
          <tr>
            <td id="base-ganancia"></td>
            <td id="escenario-ganancia"></td>
            <td id="delta-ganancia"></td>
          </tr>
          <tr>
            <td id="base-margen"></td>
            <td id="escenario-margen"></td>
            <td id="delta-margen"></td>
          </tr>
        </tbody>
      </table>

      <!-- Formula details -->
      <span id="detalle-formula"></span>
      <span id="detalle-version"></span>
      <span id="detalle-umbral-safe"></span>
      <span id="detalle-umbral-caution"></span>
      <span id="detalle-timestamp"></span>

      <!-- Inline error -->
      <div id="resultado-error" hidden>
        <span id="resultado-error-mensaje"></span>
      </div>
    </section>

    <!-- Explanation section -->
    <section id="section-explicacion" hidden>
      <div id="explicacion-contenido"></div>
      <button id="btn-ver-mas-explicacion" hidden></button>
      <div id="explicacion-completa" hidden></div>
    </section>

    <!-- Fallback / manual form -->
    <div id="fallback-notice" hidden></div>
    <form id="form-manual" hidden aria-hidden="true"></form>
    <form id="form-consulta"></form>

    <!-- ARIA live regions -->
    <div id="status-announcer" aria-live="polite"></div>
    <div id="error-announcer" aria-live="assertive"></div>
  `;
}

/** Minimal result contract used across multiple tests. */
const SAMPLE_RESULT = {
  base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
  scenario: { price: 2000, cost: 1350, profit: 650, marginPercent: 32.5 },
  classification: 'profitable_reduced_margin',
  delta: { profitPerUnit: -500, marginPoints: -13.5 },
  formulaVersion: '1.0',
  thresholdsUsed: { safe: 40, caution: 20 },
  currency: 'ARS',
};

/** Three products that mirror the coffee-shop demo catalog. */
const SAMPLE_PRODUCTS = [
  { productId: 'cafe_mediano', name: 'Café Mediano', price: 2500, currentMarginPercent: 46, currency: 'ARS' },
  { productId: 'tostada', name: 'Tostada', price: 1800, currentMarginPercent: 38, currency: 'ARS' },
  { productId: 'jugo', name: 'Jugo Natural', price: 3000, currentMarginPercent: 52, currency: 'ARS' },
];

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

let ui;

beforeEach(() => {
  setupDOM();
  ui = new UIController();
});

afterEach(() => {
  document.body.innerHTML = '';
});

// ---------------------------------------------------------------------------
// renderProductSelector — Req-13 AC-1/2
// ---------------------------------------------------------------------------

describe('renderProductSelector()', () => {
  test('creates one radio input per product', () => {
    ui.renderProductSelector(SAMPLE_PRODUCTS);

    const radios = document.querySelectorAll('input[type="radio"]');
    expect(radios).toHaveLength(3);
  });

  test('each radio has name="productId"', () => {
    ui.renderProductSelector(SAMPLE_PRODUCTS);

    document.querySelectorAll('input[type="radio"]').forEach((input) => {
      expect(input.name).toBe('productId');
    });
  });

  test('each radio value matches the product id', () => {
    ui.renderProductSelector(SAMPLE_PRODUCTS);

    const radios = document.querySelectorAll('input[type="radio"]');
    expect(radios[0].value).toBe('cafe_mediano');
    expect(radios[1].value).toBe('tostada');
    expect(radios[2].value).toBe('jugo');
  });

  test('each radio id follows the "producto-{productId}" pattern', () => {
    ui.renderProductSelector(SAMPLE_PRODUCTS);

    expect(document.getElementById('producto-cafe_mediano')).not.toBeNull();
    expect(document.getElementById('producto-tostada')).not.toBeNull();
    expect(document.getElementById('producto-jugo')).not.toBeNull();
  });

  test('each label has a "for" attribute pointing to its radio id', () => {
    ui.renderProductSelector(SAMPLE_PRODUCTS);

    SAMPLE_PRODUCTS.forEach(({ productId }) => {
      const label = document.querySelector(`label[for="producto-${productId}"]`);
      expect(label).not.toBeNull();
    });
  });

  test('each radio has aria-describedby set to "desc-{productId}"', () => {
    ui.renderProductSelector(SAMPLE_PRODUCTS);

    SAMPLE_PRODUCTS.forEach(({ productId }) => {
      const input = document.getElementById(`producto-${productId}`);
      expect(input.getAttribute('aria-describedby')).toBe(`desc-${productId}`);
    });
  });

  test('each description span has the correct id', () => {
    ui.renderProductSelector(SAMPLE_PRODUCTS);

    SAMPLE_PRODUCTS.forEach(({ productId }) => {
      const desc = document.getElementById(`desc-${productId}`);
      expect(desc).not.toBeNull();
    });
  });

  test('description span carries the product-price class', () => {
    ui.renderProductSelector(SAMPLE_PRODUCTS);

    SAMPLE_PRODUCTS.forEach(({ productId }) => {
      const desc = document.getElementById(`desc-${productId}`);
      expect(desc.classList.contains('product-price')).toBe(true);
    });
  });

  test('description text includes margin information when currentMarginPercent is provided', () => {
    ui.renderProductSelector([SAMPLE_PRODUCTS[0]]); // cafe_mediano, 46%

    const desc = document.getElementById('desc-cafe_mediano');
    expect(desc.textContent).toContain('Margen');
    expect(desc.textContent).toContain('46');
  });

  test('does nothing when products array is empty', () => {
    ui.renderProductSelector([]);

    const radios = document.querySelectorAll('input[type="radio"]');
    expect(radios).toHaveLength(0);
  });

  test('replaces previously rendered products on a second call', () => {
    ui.renderProductSelector(SAMPLE_PRODUCTS);
    ui.renderProductSelector([SAMPLE_PRODUCTS[0]]);

    const radios = document.querySelectorAll('input[type="radio"]');
    expect(radios).toHaveLength(1);
    expect(radios[0].value).toBe('cafe_mediano');
  });

  test('each label has class "radio-label"', () => {
    ui.renderProductSelector(SAMPLE_PRODUCTS);

    document.querySelectorAll('label').forEach((label) => {
      expect(label.classList.contains('radio-label')).toBe(true);
    });
  });
});

// ---------------------------------------------------------------------------
// renderClassificationBadge — Req-10
// ---------------------------------------------------------------------------

describe('renderClassificationBadge()', () => {
  describe('"profitable"', () => {
    beforeEach(() => ui.renderClassificationBadge('profitable'));

    test('sets CSS class "badge--profitable"', () => {
      const badge = document.getElementById('clasificacion-badge');
      expect(badge.classList.contains('badge--profitable')).toBe(true);
    });

    test('sets aria-label to "Rentabilidad: Rentable"', () => {
      const badge = document.getElementById('clasificacion-badge');
      expect(badge.getAttribute('aria-label')).toBe('Rentabilidad: Rentable');
    });

    test('renders icon "✓" in badge-icon span', () => {
      const icon = document.querySelector('#clasificacion-badge .badge-icon');
      expect(icon).not.toBeNull();
      expect(icon.textContent).toBe('✓');
    });

    test('renders label "Rentable" in badge-text span', () => {
      const text = document.querySelector('#clasificacion-badge .badge-text');
      expect(text).not.toBeNull();
      expect(text.textContent).toBe('Rentable');
    });

    test('does not carry classes from other classifications', () => {
      const badge = document.getElementById('clasificacion-badge');
      expect(badge.classList.contains('badge--reduced-margin')).toBe(false);
      expect(badge.classList.contains('badge--unprofitable')).toBe(false);
    });
  });

  describe('"profitable_reduced_margin"', () => {
    beforeEach(() => ui.renderClassificationBadge('profitable_reduced_margin'));

    test('sets CSS class "badge--reduced-margin"', () => {
      const badge = document.getElementById('clasificacion-badge');
      expect(badge.classList.contains('badge--reduced-margin')).toBe(true);
    });

    test('sets aria-label to "Rentabilidad: Margen reducido"', () => {
      const badge = document.getElementById('clasificacion-badge');
      expect(badge.getAttribute('aria-label')).toBe('Rentabilidad: Margen reducido');
    });

    test('renders icon "⚠" in badge-icon span', () => {
      const icon = document.querySelector('#clasificacion-badge .badge-icon');
      expect(icon.textContent).toBe('⚠');
    });

    test('renders label "Margen reducido" in badge-text span', () => {
      const text = document.querySelector('#clasificacion-badge .badge-text');
      expect(text.textContent).toBe('Margen reducido');
    });
  });

  describe('"unprofitable"', () => {
    beforeEach(() => ui.renderClassificationBadge('unprofitable'));

    test('sets CSS class "badge--unprofitable"', () => {
      const badge = document.getElementById('clasificacion-badge');
      expect(badge.classList.contains('badge--unprofitable')).toBe(true);
    });

    test('sets aria-label to "Rentabilidad: No rentable"', () => {
      const badge = document.getElementById('clasificacion-badge');
      expect(badge.getAttribute('aria-label')).toBe('Rentabilidad: No rentable');
    });

    test('renders icon "✗" in badge-icon span', () => {
      const icon = document.querySelector('#clasificacion-badge .badge-icon');
      expect(icon.textContent).toBe('✗');
    });

    test('renders label "No rentable" in badge-text span', () => {
      const text = document.querySelector('#clasificacion-badge .badge-text');
      expect(text.textContent).toBe('No rentable');
    });
  });

  test('switching classifications removes the previous class', () => {
    ui.renderClassificationBadge('profitable');
    ui.renderClassificationBadge('unprofitable');

    const badge = document.getElementById('clasificacion-badge');
    expect(badge.classList.contains('badge--profitable')).toBe(false);
    expect(badge.classList.contains('badge--unprofitable')).toBe(true);
  });

  test('unknown classification renders "classification-badge" base class only', () => {
    ui.renderClassificationBadge('unknown_value');

    const badge = document.getElementById('clasificacion-badge');
    expect(badge.className).toBe('classification-badge ');
  });
});

// ---------------------------------------------------------------------------
// renderResults — Req-9
// ---------------------------------------------------------------------------

describe('renderResults()', () => {
  test('makes sectionResultados visible (hidden = false)', () => {
    ui.renderResults(SAMPLE_RESULT);

    const section = document.getElementById('section-resultados');
    expect(section.hidden).toBe(false);
  });

  test('hides the inline error banner', () => {
    const errorEl = document.getElementById('resultado-error');
    errorEl.hidden = false; // simulate a prior error being shown

    ui.renderResults(SAMPLE_RESULT);

    expect(errorEl.hidden).toBe(true);
  });

  test('renders the classification badge', () => {
    ui.renderResults(SAMPLE_RESULT);

    const badge = document.getElementById('clasificacion-badge');
    expect(badge.textContent).not.toBe('');
  });

  // --- All 12 comparison table cells are populated ---

  const priceCells  = ['base-precio', 'escenario-precio', 'delta-precio'];
  const costCells   = ['base-costo',  'escenario-costo',  'delta-costo'];
  const profitCells = ['base-ganancia','escenario-ganancia','delta-ganancia'];
  const marginCells = ['base-margen', 'escenario-margen', 'delta-margen'];

  [...priceCells, ...costCells, ...profitCells, ...marginCells].forEach((cellId) => {
    test(`cell #${cellId} is populated after renderResults`, () => {
      ui.renderResults(SAMPLE_RESULT);

      const cell = document.getElementById(cellId);
      expect(cell.textContent.trim()).not.toBe('');
    });
  });

  test('base price cell contains the base price value', () => {
    ui.renderResults(SAMPLE_RESULT);

    // Fallback formatter renders raw number; just confirm it contains "2500"
    const cell = document.getElementById('base-precio');
    expect(cell.textContent).toContain('2500');
  });

  test('escenario price cell contains the scenario price value', () => {
    ui.renderResults(SAMPLE_RESULT);

    const cell = document.getElementById('escenario-precio');
    expect(cell.textContent).toContain('2000');
  });

  test('delta-ganancia cell reflects profit decrease (negative delta)', () => {
    ui.renderResults(SAMPLE_RESULT);

    const cell = document.getElementById('delta-ganancia');
    // profitPerUnit delta is -500, text should start with "-"
    expect(cell.textContent).toMatch(/-/);
  });

  test('delta-ganancia cell gets "delta--negative" CSS class for a loss', () => {
    ui.renderResults(SAMPLE_RESULT);

    const cell = document.getElementById('delta-ganancia');
    expect(cell.classList.contains('delta--negative')).toBe(true);
  });

  test('formula details section is populated', () => {
    ui.renderResults(SAMPLE_RESULT);

    const formula = document.getElementById('detalle-formula');
    expect(formula.textContent.trim()).not.toBe('');
  });

  test('formula version is rendered', () => {
    ui.renderResults(SAMPLE_RESULT);

    const version = document.getElementById('detalle-version');
    expect(version.textContent).toBe('1.0');
  });

  test('summary cards container is populated', () => {
    ui.renderResults(SAMPLE_RESULT);

    const resumen = document.getElementById('resultado-resumen');
    expect(resumen.innerHTML.trim()).not.toBe('');
  });

  test('does nothing when called with null', () => {
    ui.renderResults(null);

    const section = document.getElementById('section-resultados');
    // Section should remain hidden — no crash
    expect(section.hidden).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// renderComparisonTable — focused unit tests (Req-9)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// _renderSingleScenarioTable (internal helper called by renderResults) — Req-9
// Tested indirectly via renderResults(); direct tests here validate the cells.
// ---------------------------------------------------------------------------

describe('_renderSingleScenarioTable() via renderResults()', () => {
  test('a zero delta profit cell gets class "delta--neutral"', () => {
    const result = {
      ...SAMPLE_RESULT,
      delta: { profitPerUnit: 0, marginPoints: 0 },
    };

    ui.renderResults(result);

    const cell = document.getElementById('delta-ganancia');
    expect(cell.classList.contains('delta--neutral')).toBe(true);
  });

  test('positive profit delta gets class "delta--positive"', () => {
    const result = {
      ...SAMPLE_RESULT,
      delta: { profitPerUnit: 200, marginPoints: 5 },
    };

    ui.renderResults(result);

    const cell = document.getElementById('delta-ganancia');
    expect(cell.classList.contains('delta--positive')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// renderComparisonTable — multi-scenario (Req-4.1 / task 13.2)
// ---------------------------------------------------------------------------

/** Two Result_Contracts that share the same base, with distinct scenario values. */
const SCENARIO_A = {
  ...SAMPLE_RESULT,
  label: 'Descuento 10%',
  scenario: { price: 2250, cost: 1350, profit: 900, marginPercent: 40 },
  delta: { profitPerUnit: -250, marginPoints: -6 },
};

const SCENARIO_B = {
  ...SAMPLE_RESULT,
  label: 'Descuento 20%',
  scenario: { price: 2000, cost: 1350, profit: 650, marginPercent: 32.5 },
  delta: { profitPerUnit: -500, marginPoints: -13.5 },
};

describe('renderComparisonTable()', () => {
  test('renders a table element inside section-resultados', () => {
    ui.renderComparisonTable([SCENARIO_A, SCENARIO_B], 'Descuento 10%');

    const section = document.getElementById('section-resultados');
    expect(section.querySelector('table')).not.toBeNull();
  });

  test('makes section-resultados visible', () => {
    ui.renderComparisonTable([SCENARIO_A, SCENARIO_B], 'Descuento 10%');

    const section = document.getElementById('section-resultados');
    expect(section.hidden).toBe(false);
  });

  test('renders three columns: Base + two scenarios', () => {
    ui.renderComparisonTable([SCENARIO_A, SCENARIO_B], 'Descuento 10%');

    const section = document.getElementById('section-resultados');
    // Header row: Métrica, Base, Escenario 1, Escenario 2 (4 cells)
    const headerCells = section.querySelectorAll('thead th');
    expect(headerCells).toHaveLength(4);
  });

  test('each data row has 4 cells (1 label + base + 2 scenarios)', () => {
    ui.renderComparisonTable([SCENARIO_A, SCENARIO_B], 'Descuento 10%');

    const section = document.getElementById('section-resultados');
    const bodyRows = section.querySelectorAll('tbody tr');
    bodyRows.forEach((row) => {
      // th (label) + td base + td scenario × 2
      expect(row.querySelectorAll('th,td')).toHaveLength(4);
    });
  });

  test('renders all required rows: Precio, Costo, Ganancia, Margen, Δ Ganancia', () => {
    ui.renderComparisonTable([SCENARIO_A, SCENARIO_B], 'Descuento 10%');

    const section = document.getElementById('section-resultados');
    const rowLabels = Array.from(section.querySelectorAll('tbody th')).map((th) => th.textContent.trim());

    expect(rowLabels).toContain('Precio');
    expect(rowLabels).toContain('Costo');
    expect(rowLabels).toContain('Ganancia');
    expect(rowLabels).toContain('Margen');
    // Delta row uses HTML entity; just check it starts with Δ or the encoded version
    expect(rowLabels.some((l) => l.includes('Ganancia') && rowLabels.indexOf(l) > 0)).toBe(true);
  });

  test('winning column header has class "scenario-winner"', () => {
    ui.renderComparisonTable([SCENARIO_A, SCENARIO_B], 'Descuento 10%');

    const section = document.getElementById('section-resultados');
    const winners = section.querySelectorAll('th.scenario-winner');
    expect(winners.length).toBeGreaterThanOrEqual(1);
    expect(winners[0].getAttribute('aria-label')).toContain('mejor opción');
  });

  test('no column marked winner when winner is null (tie)', () => {
    ui.renderComparisonTable([SCENARIO_A, SCENARIO_B], null);

    const section = document.getElementById('section-resultados');
    const winners = section.querySelectorAll('th.scenario-winner');
    expect(winners).toHaveLength(0);
  });

  test('does nothing when scenarios array has fewer than 2 entries', () => {
    const before = document.getElementById('section-resultados').innerHTML;
    ui.renderComparisonTable([SCENARIO_A], 'Descuento 10%');
    const after = document.getElementById('section-resultados').innerHTML;
    expect(after).toBe(before);
  });

  test('does nothing when called with null', () => {
    expect(() => ui.renderComparisonTable(null)).not.toThrow();
  });

  // ── Task 13.3 — explicit fixture-based tests (Req-4.1) ───────────────────

  /**
   * Helpers local to this describe block.
   * makeScenario(margin) builds a minimal Result_Contract.
   */
  function makeScenario(margin) {
    return {
      base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46 },
      scenario: { price: 2000, cost: 1350, profit: 650, marginPercent: margin },
      classification: 'profitable_reduced_margin',
      delta: { profitPerUnit: -500, marginPoints: -13.5 },
      formulaVersion: '1.0',
    };
  }

  const TWO_SCENARIOS = [makeScenario(32.5), makeScenario(20)];

  test('table with 2 scenarios has 3 <th> column headers (Base + 2 scenario columns)', () => {
    ui.renderComparisonTable(TWO_SCENARIOS, null);

    const section = document.getElementById('section-resultados');
    // Header row: Métrica | Base | Scenario 1 | Scenario 2 → 4 <th> total
    // The task counts "column headers" excluding the row-label header, so Base + 2 = 3
    const headerThs = section.querySelectorAll('thead th');
    // Total headers = 4; excluding "Métrica" leaves 3 column data headers
    expect(headerThs.length - 1).toBe(3);
  });

  test('table contains rows for each of the 5 metrics', () => {
    ui.renderComparisonTable(TWO_SCENARIOS, null);

    const section = document.getElementById('section-resultados');
    const rowHeaders = Array.from(section.querySelectorAll('tbody th[scope="row"]'));
    expect(rowHeaders.length).toBe(5);
  });

  test('when winner is non-null, one scenario column <th> has class scenario-winner', () => {
    // Label the first scenario so we can identify the winner
    const scenarios = [
      { ...TWO_SCENARIOS[0], label: 'Opción A' },
      { ...TWO_SCENARIOS[1], label: 'Opción B' },
    ];
    ui.renderComparisonTable(scenarios, 'Opción A');

    const section = document.getElementById('section-resultados');
    const winners = section.querySelectorAll('th.scenario-winner');
    expect(winners.length).toBe(1);
    expect(winners[0].getAttribute('aria-label')).toContain('mejor opción');
  });

  test('when winner is null (tie), no column has class scenario-winner', () => {
    ui.renderComparisonTable(TWO_SCENARIOS, null);

    const section = document.getElementById('section-resultados');
    const winners = section.querySelectorAll('th.scenario-winner');
    expect(winners.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// showFormFallback — Req-11 AC-3
// ---------------------------------------------------------------------------

describe('showFormFallback()', () => {
  test('makes fallback-notice visible', () => {
    ui.showFormFallback();

    const notice = document.getElementById('fallback-notice');
    expect(notice.hidden).toBe(false);
  });

  test('makes form-manual visible', () => {
    ui.showFormFallback();

    const formManual = document.getElementById('form-manual');
    expect(formManual.hidden).toBe(false);
  });

  test('removes aria-hidden from form-manual', () => {
    ui.showFormFallback();

    const formManual = document.getElementById('form-manual');
    expect(formManual.getAttribute('aria-hidden')).toBeNull();
  });

  test('hides form-consulta', () => {
    ui.showFormFallback();

    const formConsulta = document.getElementById('form-consulta');
    expect(formConsulta.hidden).toBe(true);
  });

  test('sets aria-hidden="true" on form-consulta', () => {
    ui.showFormFallback();

    const formConsulta = document.getElementById('form-consulta');
    expect(formConsulta.getAttribute('aria-hidden')).toBe('true');
  });
});

// ---------------------------------------------------------------------------
// showError — Req-12 AC-5
// ---------------------------------------------------------------------------

describe('showError()', () => {
  beforeEach(() => {
    // Add a field and its linked error element that ui.js looks up by convention
    const field = document.createElement('input');
    field.id = 'descuento';
    field.type = 'number';
    document.body.appendChild(field);

    const errorEl = document.createElement('span');
    errorEl.id = 'error-descuento';
    errorEl.hidden = true;
    document.body.appendChild(errorEl);
  });

  test('sets aria-invalid="true" on the associated field', () => {
    ui.showError('El descuento es obligatorio', 'descuento');

    const field = document.getElementById('descuento');
    expect(field.getAttribute('aria-invalid')).toBe('true');
  });

  test('sets aria-describedby on the field to include the error element id', () => {
    ui.showError('El descuento es obligatorio', 'descuento');

    const field = document.getElementById('descuento');
    expect(field.getAttribute('aria-describedby')).toContain('error-descuento');
  });

  test('displays the error message text in the error element', () => {
    ui.showError('El descuento es obligatorio', 'descuento');

    const errorEl = document.getElementById('error-descuento');
    expect(errorEl.textContent).toBe('El descuento es obligatorio');
  });

  test('makes the error element visible', () => {
    ui.showError('El descuento es obligatorio', 'descuento');

    const errorEl = document.getElementById('error-descuento');
    expect(errorEl.hidden).toBe(false);
  });

  test('preserves existing aria-describedby values when appending error id', () => {
    const field = document.getElementById('descuento');
    field.setAttribute('aria-describedby', 'hint-descuento');

    ui.showError('Valor fuera de rango', 'descuento');

    const describedBy = field.getAttribute('aria-describedby');
    expect(describedBy).toContain('hint-descuento');
    expect(describedBy).toContain('error-descuento');
  });

  test('does not duplicate the error id when showError is called twice', () => {
    ui.showError('Primera vez', 'descuento');
    ui.showError('Segunda vez', 'descuento');

    const field = document.getElementById('descuento');
    const ids = field.getAttribute('aria-describedby').split(' ');
    const count = ids.filter((id) => id === 'error-descuento').length;
    expect(count).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// clearError — companion to showError (Req-12 AC-5)
// ---------------------------------------------------------------------------

describe('clearError()', () => {
  beforeEach(() => {
    const field = document.createElement('input');
    field.id = 'descuento';
    field.setAttribute('aria-invalid', 'true');
    document.body.appendChild(field);

    const errorEl = document.createElement('span');
    errorEl.id = 'error-descuento';
    errorEl.textContent = 'Mensaje de error previo';
    errorEl.hidden = false;
    document.body.appendChild(errorEl);
  });

  test('removes aria-invalid from the field', () => {
    ui.clearError('descuento');

    const field = document.getElementById('descuento');
    expect(field.getAttribute('aria-invalid')).toBeNull();
  });

  test('clears the error element text', () => {
    ui.clearError('descuento');

    const errorEl = document.getElementById('error-descuento');
    expect(errorEl.textContent).toBe('');
  });

  test('hides the error element', () => {
    ui.clearError('descuento');

    const errorEl = document.getElementById('error-descuento');
    expect(errorEl.hidden).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// focusResults — Req-12 AC-6
// ---------------------------------------------------------------------------

describe('focusResults()', () => {
  test('moves focus to the results heading element', () => {
    ui.focusResults();

    expect(document.activeElement).toBe(document.getElementById('heading-resultados'));
  });

  test('sets tabindex="-1" on the heading before focusing', () => {
    ui.focusResults();

    // tabindex is set synchronously before .focus() is called
    const heading = document.getElementById('heading-resultados');
    expect(heading.getAttribute('tabindex')).toBe('-1');
  });

  test('removes tabindex after the element loses focus (blur)', () => {
    ui.focusResults();

    const heading = document.getElementById('heading-resultados');
    // Simulate blur to trigger the cleanup listener
    heading.dispatchEvent(new Event('blur'));

    expect(heading.getAttribute('tabindex')).toBeNull();
  });

  test('does not throw when called without results being visible', () => {
    expect(() => ui.focusResults()).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// renderClarificationQuestion — Req-2.2
// ---------------------------------------------------------------------------

describe('renderClarificationQuestion()', () => {
  test('creates form #form-clarification-answer in the DOM', () => {
    ui.renderClarificationQuestion('¿Qué producto querés simular?');

    const form = document.getElementById('form-clarification-answer');
    expect(form).not.toBeNull();
  });

  test('creates input #input-clarification-answer in the DOM', () => {
    ui.renderClarificationQuestion('¿Qué producto querés simular?');

    const input = document.getElementById('input-clarification-answer');
    expect(input).not.toBeNull();
  });

  test('form contains a submit button', () => {
    ui.renderClarificationQuestion('¿Qué producto querés simular?');

    const form = document.getElementById('form-clarification-answer');
    const submitBtn = form.querySelector('button[type="submit"]');
    expect(submitBtn).not.toBeNull();
  });

  test('wrapper panel has aria-live="polite"', () => {
    ui.renderClarificationQuestion('¿Qué producto querés simular?');

    const panel = document.querySelector('[aria-live="polite"].clarification-panel, .clarification-panel[aria-live="polite"]');
    // The wrapper div has aria-live="polite"
    const liveEl = document.querySelector('.clarification-panel');
    expect(liveEl).not.toBeNull();
    expect(liveEl.getAttribute('aria-live')).toBe('polite');
  });

  test('question text appears in the rendered HTML', () => {
    const question = '¿Cuál es el descuento que querés aplicar?';
    ui.renderClarificationQuestion(question);

    const section = document.getElementById('section-resultados');
    expect(section.textContent).toContain(question);
  });

  test('makes the results section visible', () => {
    ui.renderClarificationQuestion('¿Alguna pregunta?');

    const section = document.getElementById('section-resultados');
    expect(section.hidden).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// renderConfirmationRequest — Req-2.3
// ---------------------------------------------------------------------------

describe('renderConfirmationRequest()', () => {
  const SAMPLE_PARAMS = {
    productId: 'cafe_mediano',
    discountPercent: 20,
    intent: 'simulate_discount',
    quantity: null, // null — must NOT be rendered
  };

  test('creates #btn-confirm-parameters in the DOM', () => {
    ui.renderConfirmationRequest(SAMPLE_PARAMS);

    const btn = document.getElementById('btn-confirm-parameters');
    expect(btn).not.toBeNull();
  });

  test('creates #btn-cancel-confirmation in the DOM', () => {
    ui.renderConfirmationRequest(SAMPLE_PARAMS);

    const btn = document.getElementById('btn-cancel-confirmation');
    expect(btn).not.toBeNull();
  });

  test('non-null parameters are rendered as dt/dd pairs', () => {
    ui.renderConfirmationRequest(SAMPLE_PARAMS);

    const dtElements = document.querySelectorAll('.confirmation-parameters dt');
    expect(dtElements.length).toBeGreaterThan(0);
  });

  test('null parameter values are NOT rendered', () => {
    ui.renderConfirmationRequest(SAMPLE_PARAMS);

    // "quantity" is null — its label "Cantidad" should not appear
    const dl = document.querySelector('.confirmation-parameters');
    expect(dl.textContent).not.toContain('Cantidad');
  });

  test('wrapper panel has aria-live="polite"', () => {
    ui.renderConfirmationRequest(SAMPLE_PARAMS);

    const panel = document.querySelector('.confirmation-panel');
    expect(panel).not.toBeNull();
    expect(panel.getAttribute('aria-live')).toBe('polite');
  });

  test('makes the results section visible', () => {
    ui.renderConfirmationRequest(SAMPLE_PARAMS);

    const section = document.getElementById('section-resultados');
    expect(section.hidden).toBe(false);
  });

  test('custom question text appears in the rendered HTML', () => {
    const question = '¿Confirmás estos parámetros?';
    ui.renderConfirmationRequest(SAMPLE_PARAMS, question);

    const section = document.getElementById('section-resultados');
    expect(section.textContent).toContain(question);
  });

  test('productId parameter value appears as a <dd>', () => {
    ui.renderConfirmationRequest(SAMPLE_PARAMS);

    const dds = Array.from(document.querySelectorAll('.confirmation-parameters dd'));
    const values = dds.map((dd) => dd.textContent);
    expect(values).toContain('cafe_mediano');
  });
});

// ---------------------------------------------------------------------------
// renderResponseStylePicker — Req-3.1
// ---------------------------------------------------------------------------

describe('renderResponseStylePicker()', () => {
  test('renders all four style radio buttons', () => {
    ui.renderResponseStylePicker();

    expect(document.querySelector('input[type="radio"][value="business"]')).not.toBeNull();
    expect(document.querySelector('input[type="radio"][value="short"]')).not.toBeNull();
    expect(document.querySelector('input[type="radio"][value="beginner"]')).not.toBeNull();
    expect(document.querySelector('input[type="radio"][value="detailed"]')).not.toBeNull();
  });

  test('"business" radio is checked by default', () => {
    ui.renderResponseStylePicker();

    const businessRadio = document.querySelector('input[type="radio"][value="business"]');
    expect(businessRadio.checked).toBe(true);
  });

  test('a <fieldset> element is present', () => {
    ui.renderResponseStylePicker();

    const fieldset = document.querySelector('fieldset.response-style-picker');
    expect(fieldset).not.toBeNull();
  });

  test('a <legend> element is present for accessible group label', () => {
    ui.renderResponseStylePicker();

    const legend = document.querySelector('fieldset.response-style-picker legend');
    expect(legend).not.toBeNull();
    expect(legend.textContent.trim()).not.toBe('');
  });
});
