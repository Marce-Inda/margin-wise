/**
 * MarginWise UIController
 * Handles all DOM rendering and manipulation for the MVP frontend.
 *
 * Responsibilities:
 *   - Render the product selector (Req-13 AC-1)
 *   - Render comparison table and classification badge (Req-9, Req-10)
 *   - Display Bedrock explanation text (Req-11)
 *   - Show manual fallback form when Bedrock is unavailable (Req-11 AC-3)
 *   - Display accessible error messages with aria-invalid / aria-describedby (Req-12 AC-5)
 *   - Move keyboard focus to results for screen reader announcement (Req-12 AC-6)
 *
 * Uses formatter.js utilities: formatCurrency, formatPercent, formatDelta
 * Works with the static DOM structure defined in index.html.
 */

/* global MarginWiseFormatter */

class UIController {
  /**
   * Initialize the controller and cache references to key DOM elements.
   * All element lookups happen once here so methods don't repeatedly query.
   */
  constructor() {
    // Product selection
    this.productRadioGroup = document.getElementById('product-radio-group');
    this.errorProductoEl = document.getElementById('error-producto');

    // Results section
    this.sectionResultados = document.getElementById('section-resultados');
    this.headingResultados = document.getElementById('heading-resultados');
    this.clasificacionBadge = document.getElementById('clasificacion-badge');
    this.resultadoResumen = document.getElementById('resultado-resumen');

    // Comparison table cells
    this.basePrecio = document.getElementById('base-precio');
    this.escenarioPrecio = document.getElementById('escenario-precio');
    this.deltaPrecio = document.getElementById('delta-precio');

    this.baseCosto = document.getElementById('base-costo');
    this.escenarioCosto = document.getElementById('escenario-costo');
    this.deltaCosto = document.getElementById('delta-costo');

    this.baseGanancia = document.getElementById('base-ganancia');
    this.escenarioGanancia = document.getElementById('escenario-ganancia');
    this.deltaGanancia = document.getElementById('delta-ganancia');

    this.baseMargen = document.getElementById('base-margen');
    this.escenarioMargen = document.getElementById('escenario-margen');
    this.deltaMargen = document.getElementById('delta-margen');

    // Calculation details
    this.detalleFormula = document.getElementById('detalle-formula');
    this.detalleVersion = document.getElementById('detalle-version');
    this.detalleUmbralSafe = document.getElementById('detalle-umbral-safe');
    this.detalleUmbralCaution = document.getElementById('detalle-umbral-caution');
    this.detalleTimestamp = document.getElementById('detalle-timestamp');

    // Error banner inside results section
    this.resultadoError = document.getElementById('resultado-error');
    this.resultadoErrorMensaje = document.getElementById('resultado-error-mensaje');

    // Explanation section
    this.sectionExplicacion = document.getElementById('section-explicacion');
    this.explicacionContenido = document.getElementById('explicacion-contenido');
    this.btnVerMasExplicacion = document.getElementById('btn-ver-mas-explicacion');
    this.explicacionCompleta = document.getElementById('explicacion-completa');

    // Fallback form
    this.fallbackNotice = document.getElementById('fallback-notice');
    this.formManual = document.getElementById('form-manual');
    this.formConsulta = document.getElementById('form-consulta');

    // ARIA live regions
    this.statusAnnouncer = document.getElementById('status-announcer');
    this.errorAnnouncer = document.getElementById('error-announcer');

    // Resolve formatter — works whether loaded via <script> or CommonJS (tests)
    this._fmt = this._resolveFormatter();
  }

  /**
   * Resolve the formatter module.
   * In browser environments the formatter attaches to globalThis.MarginWiseFormatter.
   * In CommonJS test environments it may be injected as this._fmt by the test suite.
   *
   * @returns {{ formatCurrency, formatPercent, formatDelta }}
   */
  _resolveFormatter() {
    if (typeof MarginWiseFormatter !== 'undefined') {
      return MarginWiseFormatter;
    }
    // Node.js / Jest environment — module may be pre-injected; return a no-op guard.
    return {
      formatCurrency: (v) => (typeof v === 'number' && !isNaN(v) ? String(v) : '—'),
      formatPercent: (v, d = 1) => (typeof v === 'number' && !isNaN(v) ? `${v.toFixed(d)}%` : '—'),
      formatDelta: (v) =>
        typeof v === 'number' && !isNaN(v)
          ? { text: v > 0 ? `+${v}` : String(v), sign: v > 0 ? 'positive' : v < 0 ? 'negative' : 'neutral' }
          : { text: '—', sign: 'neutral' },
    };
  }

  // ─── Product Selector ─────────────────────────────────────────────────────

  /**
   * Populate the product radio group with accessible radio buttons.
   * Each button shows the product name and its current margin percentage.
   *
   * @param {Array<{ productId: string, name: string, price: number, currentMarginPercent: number, currency?: string }>} products
   */
  renderProductSelector(products) {
    if (!this.productRadioGroup || !Array.isArray(products) || products.length === 0) {
      return;
    }

    // Clear any dynamically-added options (keep static ones if present for SSR compatibility)
    // The HTML already has three static radio buttons; if the API returns a fresh list we
    // replace them so the two sources stay in sync.
    this.productRadioGroup.innerHTML = '';

    products.forEach((product) => {
      const { productId, name, price, currentMarginPercent, currency = 'ARS' } = product;

      const inputId = `producto-${productId}`;
      const descId = `desc-${productId}`;

      // Label wrapper
      const label = document.createElement('label');
      label.className = 'radio-label';
      label.setAttribute('for', inputId);

      // Radio input
      const input = document.createElement('input');
      input.type = 'radio';
      input.id = inputId;
      input.name = 'productId';
      input.value = productId;
      input.setAttribute('aria-describedby', descId);

      // Text container
      const span = document.createElement('span');
      span.className = 'radio-text';

      // Product name
      const strong = document.createElement('strong');
      strong.textContent = name;

      // Price + margin description
      const descSpan = document.createElement('span');
      descSpan.id = descId;
      descSpan.className = 'product-price';

      const formattedPrice = this._fmt.formatCurrency(price, currency);
      const marginText =
        typeof currentMarginPercent === 'number' && !isNaN(currentMarginPercent)
          ? ` · Margen: ${this._fmt.formatPercent(currentMarginPercent)}`
          : '';

      descSpan.textContent = `${formattedPrice}${marginText}`;

      span.appendChild(strong);
      span.appendChild(descSpan);
      label.appendChild(input);
      label.appendChild(span);

      this.productRadioGroup.appendChild(label);
    });
  }

  // ─── Results ──────────────────────────────────────────────────────────────

  /**
   * Display the full result set: classification badge, summary cards,
   * comparison table, and formula details.
   *
   * @param {Object} result - Result_Contract from the API
   * @param {Object} result.base  - { price, cost, profit, marginPercent }
   * @param {Object} result.scenario - { price, cost, profit, marginPercent }
   * @param {string} result.classification - "profitable" | "profitable_reduced_margin" | "unprofitable"
   * @param {Object} result.delta - { profitPerUnit, marginPoints }
   * @param {string} [result.formulaVersion]
   * @param {Object} [result.thresholdsUsed] - { safe, caution }
   * @param {string} [result.timestamp]
   * @param {string} [result.currency='ARS']
   */
  renderResults(result) {
    if (!result) return;

    // Render sub-components
    this.renderClassificationBadge(result.classification);
    this._renderSummaryCards(result);
    this._renderSingleScenarioTable(result);
    this._renderFormulaDetails(result);
    this.renderRentabilityLabels(result);

    // 2x1 details section: show only for 2x1 promotions
    if (result.additionalContext && result.additionalContext.promotionType === '2x1') {
      this.render2x1Details(result);
    } else {
      const section2x1 = document.getElementById('section-2x1-details');
      if (section2x1) section2x1.hidden = true;
    }

    // Reveal the results section (it starts hidden in the HTML)
    if (this.sectionResultados) {
      this.sectionResultados.hidden = false;
    }

    // Hide any stale error banner
    if (this.resultadoError) {
      this.resultadoError.hidden = true;
    }

    // Announce to screen readers via polite live region
    this._announce('Los resultados del escenario están disponibles.', 'polite');
  }

  /**
   * Render summary metric cards above the comparison table.
   * Shows price, total cost, profit, and margin for the scenario.
   *
   * @private
   */
  _renderSummaryCards(result) {
    if (!this.resultadoResumen) return;

    const { scenario, classification, currency = 'ARS' } = result;
    if (!scenario) return;

    const classInfo = this._classificationMeta(classification);

    this.resultadoResumen.innerHTML = `
      <div class="summary-card">
        <span class="summary-label">Precio de venta</span>
        <span class="summary-value">${this._fmt.formatCurrency(scenario.price, currency)}</span>
      </div>
      <div class="summary-card">
        <span class="summary-label">Costo total</span>
        <span class="summary-value">${this._fmt.formatCurrency(scenario.cost, currency)}</span>
      </div>
      <div class="summary-card summary-card--highlight" data-classification="${classification}">
        <span class="summary-label">Ganancia por unidad</span>
        <span class="summary-value" style="color: ${classInfo.color}">
          ${this._fmt.formatCurrency(scenario.profit, currency)}
        </span>
      </div>
      <div class="summary-card">
        <span class="summary-label">Margen</span>
        <span class="summary-value">${this._fmt.formatPercent(scenario.marginPercent)}</span>
      </div>
    `;
  }

  /**
   * Render formula version, thresholds, and timestamp in the expandable details section.
   *
   * @private
   */
  _renderFormulaDetails(result) {
    const { formulaVersion, thresholdsUsed, timestamp } = result;

    if (this.detalleFormula) {
      this.detalleFormula.textContent =
        'costo_base + comisión = costo_total; ganancia = precio − costo_total; margen = ganancia / precio × 100';
    }
    if (this.detalleVersion) {
      this.detalleVersion.textContent = formulaVersion || '1.0';
    }
    if (this.detalleUmbralSafe && thresholdsUsed) {
      this.detalleUmbralSafe.textContent = `${thresholdsUsed.safe ?? 40}%`;
    }
    if (this.detalleUmbralCaution && thresholdsUsed) {
      this.detalleUmbralCaution.textContent = `${thresholdsUsed.caution ?? 20}%`;
    }
    if (this.detalleTimestamp) {
      const ts = timestamp ? new Date(timestamp) : new Date();
      this.detalleTimestamp.textContent = ts.toLocaleString('es-AR');
    }
  }

  // ─── Classification Badge ─────────────────────────────────────────────────

  /**
   * Render a classification badge with icon, text label, and color.
   * Never relies on color alone — always includes a text label (WCAG 1.4.1).
   *
   * @param {'profitable'|'profitable_reduced_margin'|'unprofitable'} classification
   */
  renderClassificationBadge(classification) {
    if (!this.clasificacionBadge) return;

    // Remove any existing classification classes
    this.clasificacionBadge.classList.remove(
      'badge--profitable',
      'badge--reduced-margin',
      'badge--unprofitable'
    );

    const meta = this._classificationMeta(classification);

    this.clasificacionBadge.className = `classification-badge ${meta.cssClass}`;
    this.clasificacionBadge.setAttribute('aria-label', `Rentabilidad: ${meta.label}`);

    this.clasificacionBadge.innerHTML = `
      <span class="badge-icon" aria-hidden="true">${meta.icon}</span>
      <span class="badge-text">${meta.label}</span>
    `;
  }

  /**
   * Return display metadata for a classification value.
   *
   * @param {string} classification
   * @returns {{ icon: string, label: string, cssClass: string, color: string }}
   * @private
   */
  _classificationMeta(classification) {
    switch (classification) {
      case 'profitable':
        return {
          icon: '✓',
          label: 'Rentable',
          cssClass: 'badge--profitable',
          color: 'var(--color-profitable)',
        };
      case 'profitable_reduced_margin':
        return {
          icon: '⚠',
          label: 'Margen reducido',
          cssClass: 'badge--reduced-margin',
          color: 'var(--color-reduced-margin)',
        };
      case 'unprofitable':
        return {
          icon: '✗',
          label: 'No rentable',
          cssClass: 'badge--unprofitable',
          color: 'var(--color-unprofitable)',
        };
      default:
        return {
          icon: '?',
          label: 'Sin clasificar',
          cssClass: '',
          color: 'var(--text-secondary)',
        };
    }
  }

  // ─── Comparison Table ─────────────────────────────────────────────────────

  /**
   * Populate the comparison table with base, scenario, and delta values.
   * Rows: Price, Total Cost, Profit per unit, Margin %.
   *
   * @param {Object} result - Result_Contract
   */
  _renderSingleScenarioTable(result) {
    if (!result || !result.base || !result.scenario) return;

    const { base, scenario, delta, currency = 'ARS' } = result;

    // --- Precio de venta ---
    this._setTableCell(this.basePrecio, this._fmt.formatCurrency(base.price, currency));
    this._setTableCell(this.escenarioPrecio, this._fmt.formatCurrency(scenario.price, currency));
    const priceDelta = (delta && delta.price !== undefined) ? delta.price : (scenario.price - base.price);
    this._setDeltaCell(this.deltaPrecio, priceDelta, true, 'currency', currency);

    // --- Costo total ---
    this._setTableCell(this.baseCosto, this._fmt.formatCurrency(base.cost, currency));
    this._setTableCell(this.escenarioCosto, this._fmt.formatCurrency(scenario.cost, currency));
    // Cost delta: a decrease (negative) is neutral/good; we invert sign styling
    const costDelta = delta ? (delta.cost !== undefined ? delta.cost : scenario.cost - base.cost) : scenario.cost - base.cost;
    this._setDeltaCell(this.deltaCosto, costDelta, false /* lower cost is not "positive" for color */, 'currency', currency);

    // --- Ganancia por unidad ---
    this._setTableCell(this.baseGanancia, this._fmt.formatCurrency(base.profit, currency));
    this._setTableCell(this.escenarioGanancia, this._fmt.formatCurrency(scenario.profit, currency));
    const profitDelta = delta ? delta.profitPerUnit : scenario.profit - base.profit;
    this._setDeltaCell(this.deltaGanancia, profitDelta, true, 'currency', currency);

    // --- Margen % ---
    this._setTableCell(this.baseMargen, this._fmt.formatPercent(base.marginPercent));
    this._setTableCell(this.escenarioMargen, this._fmt.formatPercent(scenario.marginPercent));
    const marginDelta = delta ? delta.marginPoints : scenario.marginPercent - base.marginPercent;
    this._setDeltaCell(this.deltaMargen, marginDelta, true, 'pp');
  }

  /**
   * Set plain text content on a table cell.
   *
   * @param {HTMLElement|null} cell
   * @param {string} text
   * @private
   */
  _setTableCell(cell, text) {
    if (!cell) return;
    cell.textContent = text;
    // Remove any stale delta classes
    cell.classList.remove('delta--positive', 'delta--negative', 'delta--neutral');
  }

  /**
   * Set a delta cell: formats value with +/- prefix and applies color class.
   * For currency deltas the value is formatted as es-AR currency (e.g. -$500,00).
   * For margin deltas the value is formatted in pp with comma decimal (e.g. -13,5 pp).
   *
   * @param {HTMLElement|null} cell
   * @param {number} rawDelta - Numeric difference (can be positive, negative, zero)
   * @param {boolean} positiveIsGood - Whether positive delta should be styled green
   * @param {'raw'|'currency'|'pp'} [format='raw'] - How to format the delta text
   * @param {string} [currency='ARS'] - ISO currency code, used when format='currency'
   * @private
   */
  _setDeltaCell(cell, rawDelta, positiveIsGood, format = 'raw', currency = 'ARS') {
    if (!cell) return;
    // Determine sign for CSS class (use raw numeric value regardless of format)
    const { sign } = this._fmt.formatDelta(rawDelta);

    // Build display text
    let text;
    if (typeof rawDelta !== 'number' || isNaN(rawDelta)) {
      text = '—';
    } else if (format === 'currency') {
      // Format as signed es-AR currency
      const absFormatted = this._fmt.formatCurrency(Math.abs(rawDelta), currency);
      if (rawDelta > 0) {
        text = `+${absFormatted}`;
      } else if (rawDelta < 0) {
        text = `-${absFormatted}`;
      } else {
        text = absFormatted;
      }
    } else if (format === 'pp') {
      // Format margin points with comma decimal (es-AR) and "pp" suffix
      const absVal = Math.abs(rawDelta).toLocaleString('es-AR', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      });
      if (rawDelta > 0) {
        text = `+${absVal} pp`;
      } else if (rawDelta < 0) {
        text = `-${absVal} pp`;
      } else {
        text = `${absVal} pp`;
      }
    } else {
      // Legacy raw format (kept for callers that don't pass format)
      const result = this._fmt.formatDelta(rawDelta);
      text = result.text;
    }

    cell.textContent = text;

    // Remove all delta classes before re-applying
    cell.classList.remove('delta--positive', 'delta--negative', 'delta--neutral');

    if (sign === 'neutral') {
      cell.classList.add('delta--neutral');
    } else if (positiveIsGood) {
      cell.classList.add(sign === 'positive' ? 'delta--positive' : 'delta--negative');
    } else {
      // For cost: a negative delta (cost went down) is good
      cell.classList.add(sign === 'negative' ? 'delta--positive' : 'delta--negative');
    }
  }

  // ─── Rentability Labels ───────────────────────────────────────────────────

  /**
   * Render the rentability label text, per-hundred phrase, and sub-minimum warning.
   * Called from renderResults().
   *
   * @param {Object} result - Result_Contract
   */
  renderRentabilityLabels(result) {
    if (!result || !result.scenario) return;

    const { scenario, classification, thresholdsUsed } = result;
    const caution = (thresholdsUsed && thresholdsUsed.caution) ?? 20;

    // ── Classification label ──────────────────────────────────────────────
    const labelEl = document.getElementById('clasificacion-label');
    if (labelEl) {
      const labelMap = {
        profitable: 'Rentable desde 40 %',
        profitable_reduced_margin: 'Margen reducido desde 20 % hasta menos de 40 %',
        unprofitable: 'No rentable por debajo de 20 %',
      };
      labelEl.textContent = labelMap[classification] || '';
    }

    // ── Per-hundred phrase ────────────────────────────────────────────────
    // For 2x1: use transactionMetrics so the phrase reflects the full
    // promotion (ingreso y ganancia/pérdida de la misma operación).
    // For all other scenarios: use scenario.profit / scenario.price.
    const phraseEl = document.getElementById('per-hundred-phrase');
    if (phraseEl) {
      let operationProfit, operationRevenue;

      const is2x1 =
        result.additionalContext &&
        result.additionalContext.promotionType === '2x1' &&
        result.additionalContext.transactionMetrics;

      if (is2x1) {
        // 2x1: measure against the actual transaction (1 unidad cobrada, 2 entregadas)
        const tm = result.additionalContext.transactionMetrics;
        operationProfit = tm.operationProfit;
        operationRevenue = tm.operationRevenue;
      } else {
        operationProfit = scenario.profit;
        operationRevenue = scenario.price;
      }

      if (typeof operationProfit === 'number' && typeof operationRevenue === 'number' && operationRevenue > 0) {
        const xNum = Math.abs(operationProfit / operationRevenue * 100);
        const x = xNum.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        if (operationProfit > 0) {
          phraseEl.textContent = `Por cada $100 cobrados, ganás $${x}.`;
        } else if (operationProfit < 0) {
          phraseEl.textContent = `Por cada $100 cobrados, perdés $${x}.`;
        } else {
          phraseEl.textContent = 'Por cada $100 cobrados, el negocio está en equilibrio.';
        }
      } else {
        phraseEl.textContent = '';
      }
    }

    // ── Sub-minimum warning ───────────────────────────────────────────────
    const subMinEl = document.getElementById('sub-minimum-line');
    if (subMinEl) {
      const margin = scenario.marginPercent;
      if (typeof margin === 'number' && margin > 0 && margin < caution) {
        subMinEl.textContent = `Este margen está por debajo del mínimo recomendado del ${caution} %.`;
        subMinEl.hidden = false;
      } else {
        subMinEl.hidden = true;
      }
    }
  }

  // ─── 2x1 Details ─────────────────────────────────────────────────────────

  /**
   * Render transaction-level 2x1 details inside section-2x1-details.
   * Shows and hides the section depending on the promotion type.
   *
   * @param {Object} result - Result_Contract with additionalContext.transactionMetrics
   */
  render2x1Details(result) {
    const section = document.getElementById('section-2x1-details');
    if (!section) return;

    const tm = result && result.additionalContext && result.additionalContext.transactionMetrics;
    if (!tm) {
      section.hidden = true;
      return;
    }

    const currency = (result && result.base && result.base.currency) || 'ARS';

    this._setEl('2x1-operacion-ingreso', this._fmt.formatCurrency(tm.operationRevenue, currency));
    this._setEl('2x1-operacion-costo', this._fmt.formatCurrency(tm.operationCost, currency));
    this._setEl('2x1-operacion-ganancia', this._fmt.formatCurrency(tm.operationProfit, currency));
    this._setEl('2x1-operacion-margen', this._fmt.formatPercent(tm.operationMarginPercent));

    // Per-unit average profit: operationProfit / 2
    const perUnit = typeof tm.operationProfit === 'number' ? tm.operationProfit / 2 : null;
    this._setEl('2x1-por-unidad', perUnit !== null ? this._fmt.formatCurrency(perUnit, currency) : '—');

    section.hidden = false;
  }

  // ─── Operation Totals ─────────────────────────────────────────────────────

  /**
   * Render totals for a multi-unit operation.
   * Hides section when quantity <= 1.
   *
   * @param {Object} result - Result_Contract
   * @param {number} quantity - Number of units
   * @param {string} scenarioType - 'discount' | '2x1' | 'combo' | 'target-margin'
   */
  renderOperationTotals(result, quantity, scenarioType) {
    const section = document.getElementById('section-operacion-completa');
    if (!section) return;

    if (!quantity || quantity <= 1) {
      section.hidden = true;
      return;
    }

    if (!result || !result.scenario) {
      section.hidden = true;
      return;
    }

    const currency = (result.base && result.base.currency) || 'ARS';
    let totalRevenue, totalCost, totalProfit;

    if (scenarioType === '2x1') {
      // For 2x1: each "operation" uses Q/2 promotions
      const tm = result.additionalContext && result.additionalContext.transactionMetrics;
      if (!tm) { section.hidden = true; return; }

      const promotions = quantity / 2;
      totalRevenue = tm.operationRevenue * promotions;
      totalCost = tm.operationCost * promotions;
      totalProfit = tm.operationProfit * promotions;
    } else {
      // discount / combo / target-margin: simple multiplication
      totalRevenue = result.scenario.price * quantity;
      totalCost = result.scenario.cost * quantity;
      totalProfit = result.scenario.profit * quantity;
    }

    this._setEl('operacion-total-ingresos', this._fmt.formatCurrency(totalRevenue, currency));
    this._setEl('operacion-total-costos', this._fmt.formatCurrency(totalCost, currency));
    this._setEl('operacion-total-ganancia', this._fmt.formatCurrency(totalProfit, currency));

    // Apply negative-value styling
    const gananciaEl = document.getElementById('operacion-total-ganancia');
    if (gananciaEl) {
      if (totalProfit < 0) {
        gananciaEl.classList.add('valor-negativo');
      } else {
        gananciaEl.classList.remove('valor-negativo');
      }
    }

    // Delta comparison row (scenario total profit vs. base total profit)
    const deltaEl = document.getElementById('operacion-comparacion-delta');
    if (deltaEl && result.base) {
      const baseTotalProfit = result.base.profit * quantity;
      const delta = totalProfit - baseTotalProfit;
      // Format as signed currency (same style as the other total cells)
      const absFormatted = this._fmt.formatCurrency(Math.abs(delta), currency);
      let deltaText;
      if (delta > 0)       deltaText = `+${absFormatted}`;
      else if (delta < 0)  deltaText = `-${absFormatted}`;
      else                 deltaText = absFormatted;
      const sign = delta > 0 ? 'positive' : delta < 0 ? 'negative' : 'neutral';
      deltaEl.textContent = `Diferencia vs. precio actual: ${deltaText}`;
      deltaEl.className = `comparison-row delta--${sign}`;
      deltaEl.hidden = false;
    }

    section.hidden = false;
  }

  // ─── Multi-Scenario Comparison Table ─────────────────────────────────────

  /**
   * Render a side-by-side comparison table for two or more scenario results.
   * The first column shows the shared base values; each subsequent column shows
   * one scenario's values and the profit/margin delta vs. the base.
   *
   * The winning scenario column header receives the class `scenario-winner` and
   * an updated `aria-label` so screen readers announce the best outcome.
   * A result with `winner: null` means a tie; no column is highlighted.
   *
   * @param {Object[]} scenarios - Array of Result_Contracts
   *   Each element has: { base, scenario, classification, delta, label? }
   * @param {string|null} winner - Scenario label/type of the winning column, or null for tie
   *
   * Requirements: 4.1
   */
  renderComparisonTable(scenarios, winner) {
    if (!this.sectionResultados) return;
    if (!Array.isArray(scenarios) || scenarios.length < 2) return;

    // Hide the stale error banner if visible
    if (this.resultadoError) {
      this.resultadoError.hidden = true;
    }

    const currency = (scenarios[0].base && scenarios[0].base.currency) || 'ARS';

    // ── Build column headers ─────────────────────────────────────────────
    // First column: "Base" values taken from scenarios[0].base
    // Subsequent columns: each scenario's scenario-side values
    const baseHeader = `<th scope="col">Base</th>`;

    const scenarioHeaders = scenarios.map((s, i) => {
      const label = s.label || s.scenarioType || `Escenario ${i + 1}`;
      const isWinner = winner !== null && (s.label === winner || s.scenarioType === winner || String(i + 1) === String(winner));
      const cls = `scenario-col${isWinner ? ' scenario-winner' : ''}`;
      const ariaLabel = isWinner ? `${label} (mejor opción)` : label;
      return `<th scope="col" class="${this._escapeHtml(cls)}" aria-label="${this._escapeHtml(ariaLabel)}">${this._escapeHtml(label)}</th>`;
    }).join('');

    // ── Build data rows ──────────────────────────────────────────────────
    // Base column always shows the first scenario's base values (they share the same base).
    const base = scenarios[0].base;

    const rows = [
      {
        label: 'Precio',
        baseVal: this._fmt.formatCurrency(base.price, currency),
        scenarioFn: (s) => this._fmt.formatCurrency(s.scenario.price, currency),
        deltaFn: null, // price delta not shown; row shows scenario price directly
      },
      {
        label: 'Costo',
        baseVal: this._fmt.formatCurrency(base.cost, currency),
        scenarioFn: (s) => this._fmt.formatCurrency(s.scenario.cost, currency),
        deltaFn: null,
      },
      {
        label: 'Ganancia',
        baseVal: this._fmt.formatCurrency(base.profit, currency),
        scenarioFn: (s) => this._fmt.formatCurrency(s.scenario.profit, currency),
        deltaFn: null,
      },
      {
        label: 'Margen',
        baseVal: this._fmt.formatPercent(base.marginPercent),
        scenarioFn: (s) => this._fmt.formatPercent(s.scenario.marginPercent),
        deltaFn: null,
      },
      {
        label: '&#916; Ganancia',
        baseVal: '—',
        scenarioFn: (s) => {
          const delta = s.delta ? s.delta.profitPerUnit : (s.scenario.profit - base.profit);
          const { text } = this._fmt.formatDelta(delta);
          return text;
        },
        deltaFn: (s) => {
          const delta = s.delta ? s.delta.profitPerUnit : (s.scenario.profit - base.profit);
          return delta;
        },
      },
    ];

    const tbodyRows = rows.map((row) => {
      const baseTd = `<td>${row.baseVal}</td>`;
      const scenarioTds = scenarios.map((s, i) => {
        const isWinner = winner !== null && (s.label === winner || s.scenarioType === winner || String(i + 1) === String(winner));
        const cls = `scenario-col${isWinner ? ' scenario-winner' : ''}`;
        const displayVal = row.scenarioFn(s);

        // Add delta sign class to Δ Ganancia cells
        let extraClass = '';
        if (row.deltaFn) {
          const rawDelta = row.deltaFn(s);
          if (typeof rawDelta === 'number') {
            extraClass = rawDelta > 0 ? ' delta--positive' : rawDelta < 0 ? ' delta--negative' : ' delta--neutral';
          }
        }

        return `<td class="${this._escapeHtml(cls)}${extraClass}">${this._escapeHtml(displayVal)}</td>`;
      }).join('');
      return `<tr><th scope="row">${row.label}</th>${baseTd}${scenarioTds}</tr>`;
    }).join('');

    // ── Assemble the full table ───────────────────────────────────────────
    const winnerAnnouncement = winner !== null
      ? `<p class="comparison-winner-announcement" role="status" aria-live="polite">Mejor opción: <strong>${this._escapeHtml(winner)}</strong></p>`
      : `<p class="comparison-winner-announcement" role="status" aria-live="polite">Los escenarios tienen el mismo resultado.</p>`;

    this.sectionResultados.innerHTML = `
      <div class="comparison-wrapper">
        ${winnerAnnouncement}
        <div class="comparison-table-scroll" tabindex="0" aria-label="Tabla de comparación de escenarios, desplazable">
          <table class="comparison-table" role="table">
            <caption>Comparación de escenarios</caption>
            <thead>
              <tr>
                <th scope="col">Métrica</th>
                ${baseHeader}
                ${scenarioHeaders}
              </tr>
            </thead>
            <tbody>
              ${tbodyRows}
            </tbody>
          </table>
        </div>
      </div>
    `;

    this.sectionResultados.hidden = false;

    this._announce(
      winner !== null
        ? `Comparación lista. Mejor opción: ${winner}.`
        : 'Comparación lista. Los escenarios tienen el mismo resultado.',
      'polite'
    );
  }

  // ─── Local Fallback Notice ────────────────────────────────────────────────

  /**
   * Show the local-fallback-notice banner when results come from ManualClient.
   */
  showLocalFallbackNotice() {
    const el = document.getElementById('local-fallback-notice');
    if (!el) return;
    el.textContent = 'Resultado calculado localmente (el servidor no está disponible).';
    el.hidden = false;
    this._announce('Resultado calculado localmente (el servidor no está disponible).', 'polite');
  }

  // ─── Internal helper ──────────────────────────────────────────────────────

  /**
   * Set textContent on a DOM element by id.
   * @param {string} id
   * @param {string} text
   * @private
   */
  _setEl(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  /**
   * Display Bedrock explanation text and recommendation.
   * If explanation is null/undefined, hides the explanation section.
   *
   * @param {{ explanation: string, recommendation: string, sentiment?: 'positive'|'neutral'|'negative' }|null} explanationData
   */
  renderExplanation(explanationData) {
    if (!this.sectionExplicacion) return;

    if (!explanationData || !explanationData.explanation) {
      this.sectionExplicacion.hidden = true;
      return;
    }

    const { explanation, recommendation, sentiment } = explanationData;

    // Apply sentiment class for optional visual treatment
    this.sectionExplicacion.className = 'section-explicacion';
    if (sentiment) {
      this.sectionExplicacion.classList.add(`sentiment--${sentiment}`);
    }

    // Build explanation content
    let html = `<p class="explanation-text">${this._escapeHtml(explanation)}</p>`;

    if (recommendation) {
      html += `<p class="explanation-recommendation"><strong>Recomendación:</strong> ${this._escapeHtml(recommendation)}</p>`;
    }

    // Decide whether to truncate (> ~500 chars: show first 500, reveal rest on "Ver más")
    const TRUNCATE_AT = 500;
    if (explanation.length > TRUNCATE_AT) {
      const preview = explanation.substring(0, TRUNCATE_AT);
      const rest = explanation.substring(TRUNCATE_AT);

      this.explicacionContenido.innerHTML = `
        <p class="explanation-text">
          <span id="explicacion-preview">${this._escapeHtml(preview)}&hellip;</span>
        </p>
        ${recommendation ? `<p class="explanation-recommendation"><strong>Recomendación:</strong> ${this._escapeHtml(recommendation)}</p>` : ''}
      `;

      if (this.explicacionCompleta) {
        this.explicacionCompleta.innerHTML = `<p>${this._escapeHtml(rest)}</p>`;
        this.explicacionCompleta.hidden = true;
      }

      if (this.btnVerMasExplicacion) {
        this.btnVerMasExplicacion.hidden = false;
        this.btnVerMasExplicacion.setAttribute('aria-expanded', 'false');
        this.btnVerMasExplicacion.onclick = () => this._toggleExplanation();
      }
    } else {
      this.explicacionContenido.innerHTML = html;

      if (this.btnVerMasExplicacion) {
        this.btnVerMasExplicacion.hidden = true;
      }
      if (this.explicacionCompleta) {
        this.explicacionCompleta.hidden = true;
      }
    }

    this.sectionExplicacion.hidden = false;
  }

  /**
   * Toggle the full explanation section when the user clicks "Ver más".
   * @private
   */
  _toggleExplanation() {
    if (!this.explicacionCompleta || !this.btnVerMasExplicacion) return;

    const isExpanded = this.btnVerMasExplicacion.getAttribute('aria-expanded') === 'true';

    this.explicacionCompleta.hidden = isExpanded;
    this.btnVerMasExplicacion.setAttribute('aria-expanded', String(!isExpanded));
    this.btnVerMasExplicacion.textContent = isExpanded
      ? 'Ver explicación completa'
      : 'Ocultar explicación';
  }

  // ─── Fallback Form ────────────────────────────────────────────────────────

  /**
   * Reveal the manual fallback form when Bedrock is unavailable.
   * Hides the natural-language query form and shows the notice + manual form.
   * Updates aria-hidden so the form becomes accessible to assistive technology.
   *
   * Requirement: Req-11 AC-3 — app must work without Bedrock via forms and buttons.
   */
  showFormFallback() {
    // Show the notice banner
    if (this.fallbackNotice) {
      this.fallbackNotice.hidden = false;
    }

    // Reveal the manual form
    if (this.formManual) {
      this.formManual.hidden = false;
      this.formManual.removeAttribute('aria-hidden');
    }

    // Hide (but don't destroy) the natural language form
    if (this.formConsulta) {
      this.formConsulta.hidden = true;
      this.formConsulta.setAttribute('aria-hidden', 'true');
    }

    // Announce change to screen readers
    this._announce(
      'El modo de lenguaje natural no está disponible. Podés usar el formulario manual.',
      'polite'
    );
  }

  // ─── Error Display ────────────────────────────────────────────────────────

  /**
   * Display an accessible error message.
   * - If `fieldName` is provided, links the error to the field via aria-describedby
   *   and sets aria-invalid="true" on that field.
   * - If no field, writes to the error live region for immediate announcement.
   *
   * Requirement: Req-12 AC-5 — errors must have text, aria-describedby, aria-invalid.
   *
   * @param {string} message - Human-readable error text
   * @param {string} [fieldName] - ID of the associated form field
   */
  showError(message, fieldName) {
    if (fieldName) {
      const field = document.getElementById(fieldName);
      const errorEl = document.getElementById(`error-${fieldName}`);

      if (field) {
        field.setAttribute('aria-invalid', 'true');
        // Ensure the error container id is listed in aria-describedby
        const existing = field.getAttribute('aria-describedby') || '';
        const errorId = `error-${fieldName}`;
        if (!existing.includes(errorId)) {
          field.setAttribute('aria-describedby', `${existing} ${errorId}`.trim());
        }
      }

      if (errorEl) {
        errorEl.textContent = message;
        errorEl.hidden = false;
      } else {
        // Fallback: announce via live region
        this._announce(message, 'assertive');
      }
    } else {
      // No field association — announce immediately via assertive live region
      this._announce(message, 'assertive');
    }
  }

  /**
   * Clear a previously shown field error and restore validity state.
   *
   * @param {string} fieldName - ID of the form field whose error should be cleared
   */
  clearError(fieldName) {
    if (!fieldName) return;

    const field = document.getElementById(fieldName);
    const errorEl = document.getElementById(`error-${fieldName}`);

    if (field) {
      field.removeAttribute('aria-invalid');
    }
    if (errorEl) {
      errorEl.textContent = '';
      errorEl.hidden = true;
    }
  }

  // ─── Focus Management ─────────────────────────────────────────────────────

  /**
   * Move keyboard focus to the results heading so screen readers announce
   * that new results are ready.
   *
   * Requirement: Req-12 AC-6 — use aria-live regions to announce results.
   * The results section itself has aria-live="polite" but programmatic focus
   * ensures assistive technologies with less reliable live-region support
   * also receive the update.
   */
  focusResults() {
    if (!this.headingResultados) return;

    // tabindex="-1" allows programmatic focus on non-interactive elements
    this.headingResultados.setAttribute('tabindex', '-1');
    this.headingResultados.focus();

    // Remove tabindex after blur so the element doesn't appear in the tab order
    const onBlur = () => {
      this.headingResultados.removeAttribute('tabindex');
      this.headingResultados.removeEventListener('blur', onBlur);
    };
    this.headingResultados.addEventListener('blur', onBlur);
  }

  // ─── Loading State ────────────────────────────────────────────────────────

  /**
   * Show or hide the loading spinner and disable/enable the submit button.
   *
   * @param {boolean} isLoading
   */
  setLoading(isLoading) {
    const spinner = document.getElementById('loading-indicator');
    const btnAnalizar = document.getElementById('btn-analizar');
    const btnCalcular = document.getElementById('btn-calcular-manual');

    if (spinner) {
      spinner.hidden = !isLoading;
      spinner.setAttribute('aria-hidden', String(!isLoading));
    }
    if (btnAnalizar) {
      btnAnalizar.disabled = isLoading;
    }
    if (btnCalcular) {
      btnCalcular.disabled = isLoading;
    }

    if (isLoading) {
      this._announce('Calculando…', 'polite');
    }
  }

  /**
   * Display an error inside the results section (e.g. API failure mid-flow).
   *
   * @param {string} message
   */
  showResultError(message) {
    if (this.resultadoError) {
      this.resultadoError.hidden = false;
    }
    if (this.resultadoErrorMensaje) {
      this.resultadoErrorMensaje.textContent = message;
    }
    this._announce(message, 'assertive');
  }

  // ─── Utilities ────────────────────────────────────────────────────────────

  /**
   * Write a message to the appropriate ARIA live region.
   *
   * @param {string} message
   * @param {'polite'|'assertive'} [urgency='polite']
   * @private
   */
  _announce(message, urgency = 'polite') {
    const target = urgency === 'assertive' ? this.errorAnnouncer : this.statusAnnouncer;
    if (!target) return;

    // Clear first so identical consecutive messages still trigger an announcement
    target.textContent = '';
    // Use setTimeout to ensure the DOM mutation is detected as a change
    setTimeout(() => {
      target.textContent = message;
    }, 50);
  }

  // ─── Response Style Picker ───────────────────────────────────────────────

  /**
   * Render a fieldset of radio buttons that lets the user pick an explanation style.
   * Injects the picker into #response-style-container when present; otherwise
   * appends it after #section-resultados so the page always has a usable location.
   *
   * Styles:
   *   business  — Profesional (default)
   *   short     — Resumen
   *   beginner  — Principiante
   *   detailed  — Detallado
   *
   * Requirement: 3.1
   */
  renderResponseStylePicker() {
    const styles = [
      { value: 'business', label: 'Profesional', checked: true },
      { value: 'short',    label: 'Resumen',      checked: false },
      { value: 'beginner', label: 'Principiante', checked: false },
      { value: 'detailed', label: 'Detallado',    checked: false },
    ];

    const fieldset = document.createElement('fieldset');
    fieldset.className = 'response-style-picker';

    const legend = document.createElement('legend');
    legend.textContent = 'Estilo de explicación';
    fieldset.appendChild(legend);

    styles.forEach(({ value, label, checked }) => {
      const labelEl = document.createElement('label');
      labelEl.className = 'radio-label';

      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'response-style';
      input.value = value;
      if (checked) input.checked = true;

      const spanEl = document.createElement('span');
      spanEl.className = 'radio-text';
      spanEl.textContent = label;

      labelEl.appendChild(input);
      labelEl.appendChild(spanEl);
      fieldset.appendChild(labelEl);
    });

    // Prefer the dedicated container; fall back to appending after results section.
    const container = document.getElementById('response-style-container');
    if (container) {
      container.innerHTML = '';
      container.appendChild(fieldset);
    } else {
      const resultados = document.getElementById('section-resultados');
      if (resultados && resultados.parentNode) {
        resultados.parentNode.insertBefore(fieldset, resultados);
      } else {
        document.body.appendChild(fieldset);
      }
    }
  }

  // ─── Clarification UI ────────────────────────────────────────────────────

  /**
   * Display a clarification question from Bedrock in the results area.
   * Renders a text input and submit button so the user can answer.
   * The form id must match the event listener in app.js: #form-clarification-answer.
   *
   * Requirement: 2.2
   *
   * @param {string} question - The clarification question to show
   */
  renderClarificationQuestion(question) {
    if (!this.sectionResultados) return;

    // Hide the stale error banner if visible
    if (this.resultadoError) {
      this.resultadoError.hidden = true;
    }

    const safeQuestion = this._escapeHtml(question || '¿Podés darnos más detalles?');

    this.sectionResultados.innerHTML = `
      <div class="clarification-panel" role="region" aria-live="polite" aria-label="Pregunta de aclaración">
        <p class="clarification-question">${safeQuestion}</p>
        <form id="form-clarification-answer" novalidate>
          <label for="input-clarification-answer">Tu respuesta:</label>
          <input
            type="text"
            id="input-clarification-answer"
            name="answer"
            required
            autocomplete="off"
            aria-required="true"
          >
          <span id="error-input-clarification-answer" class="field-error" hidden></span>
          <button type="submit" class="btn btn--primary">Continuar</button>
        </form>
      </div>
    `;

    this.sectionResultados.hidden = false;

    // Move focus to the input so the user can type immediately
    const input = document.getElementById('input-clarification-answer');
    if (input) {
      input.focus();
    }

    this._announce('Se necesita información adicional. Revisá la pregunta y escribí tu respuesta.', 'polite');
  }

  // ─── Confirmation UI ──────────────────────────────────────────────────────

  /**
   * Display extracted parameters for the user to confirm or cancel.
   * Renders a <dl> list of parameter name/value pairs plus confirm/cancel buttons.
   * Button ids must match the event listeners in app.js:
   *   #btn-confirm-parameters, #btn-cancel-confirmation.
   *
   * Requirement: 2.3
   *
   * @param {Object} parameters - Key/value pairs extracted by Bedrock (null values skipped)
   * @param {string} [question='¿Estos son los parámetros correctos?'] - Confirmation prompt
   */
  renderConfirmationRequest(parameters, question = '¿Estos son los parámetros correctos?') {
    if (!this.sectionResultados) return;

    // Hide the stale error banner if visible
    if (this.resultadoError) {
      this.resultadoError.hidden = true;
    }

    const safeQuestion = this._escapeHtml(question);

    // Build the parameter label map for human-readable names
    const labelMap = {
      productId: 'Producto',
      discountPercent: 'Descuento',
      promotionType: 'Tipo de promoción',
      quantity: 'Cantidad',
      targetMarginPercent: 'Margen objetivo',
      comboDiscount: 'Descuento combo',
      intent: 'Acción',
      confidence: 'Confianza',
    };

    // Build <dt>/<dd> pairs; skip null/undefined values
    let dtDdPairs = '';
    if (parameters && typeof parameters === 'object') {
      Object.entries(parameters).forEach(([key, value]) => {
        if (value === null || value === undefined) return;

        const label = labelMap[key] || key;
        let displayValue = value;

        // Format discount/margin as percentage strings
        if (key === 'discountPercent' || key === 'targetMarginPercent' || key === 'comboDiscount') {
          displayValue = `${value}%`;
        }
        // Format confidence as percentage
        if (key === 'confidence' && typeof value === 'number') {
          displayValue = `${Math.round(value * 100)}%`;
        }

        dtDdPairs += `<dt>${this._escapeHtml(label)}</dt><dd>${this._escapeHtml(String(displayValue))}</dd>`;
      });
    }

    this.sectionResultados.innerHTML = `
      <div class="confirmation-panel" role="region" aria-live="polite" aria-label="Confirmación de parámetros">
        <p class="confirmation-question">${safeQuestion}</p>
        <dl class="confirmation-parameters">
          ${dtDdPairs || '<dt>Sin parámetros</dt><dd>—</dd>'}
        </dl>
        <div class="confirmation-actions">
          <button id="btn-confirm-parameters" type="button" class="btn btn--primary">Confirmar</button>
          <button id="btn-cancel-confirmation" type="button" class="btn btn--secondary">Cancelar</button>
        </div>
      </div>
    `;

    this.sectionResultados.hidden = false;

    // Move focus to the confirm button so keyboard users can act immediately
    const confirmBtn = document.getElementById('btn-confirm-parameters');
    if (confirmBtn) {
      confirmBtn.focus();
    }

    this._announce('Confirmá los parámetros antes de continuar.', 'polite');
  }

  /**
   * Escape a string for safe injection into innerHTML.
   *
   * @param {string} str
   * @returns {string}
   * @private
   */
  _escapeHtml(str) {
    if (typeof str !== 'string') return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}

// ─── Export ──────────────────────────────────────────────────────────────────

// CommonJS (Jest / Node test environments)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = UIController;
}

// Browser globals
if (typeof window !== 'undefined') {
  window.UIController = UIController;
  /**
   * Singleton instance created after the DOM is ready.
   * Access via `window.uiController` from app.js.
   */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      window.uiController = new UIController();
    });
  } else {
    window.uiController = new UIController();
  }
}
