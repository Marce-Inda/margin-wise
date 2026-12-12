/**
 * MarginWise UI Controller
 * Handles DOM rendering and user interface updates
 */

class UIController {
  constructor() {
    this.formatter = typeof Formatter !== 'undefined' ? Formatter : null;
  }

  /**
   * Render product selector with accessible controls
   * @param {Array} products - Array of product objects
   * @param {string} containerId - ID of container element
   */
  renderProductSelector(products, containerId = 'product-selector') {
    const container = document.getElementById(containerId);
    if (!container) return;

    const fieldset = document.createElement('fieldset');
    fieldset.innerHTML = '<legend>Seleccione un producto</legend>';

    products.forEach((product) => {
      const label = document.createElement('label');
      label.className = 'radio-label';

      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'product';
      input.value = product.productId;
      input.required = true;
      input.setAttribute('aria-label', `${product.name} - $${(product.price / 100).toFixed(2)}`);

      const span = document.createElement('span');
      span.textContent = `${product.name}`;

      label.appendChild(input);
      label.appendChild(span);
      fieldset.appendChild(label);
    });

    container.innerHTML = '';
    container.appendChild(fieldset);
  }

  /**
   * Render comparison table with scenario results
   * @param {Object} result - Result contract from API
   * @param {string} containerId - ID of container element
   */
  renderComparisonTable(result, containerId = 'results-table') {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!result || !result.base || !result.scenario) {
      this.showError('Resultado inválido', containerId);
      return;
    }

    const currency = result.base.currency || 'ARS';

    const table = document.createElement('table');
    table.className = 'comparison-table';
    table.setAttribute('role', 'grid');

    // Header row
    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    ['Métrica', 'Actual', 'Escenario', 'Cambio'].forEach((header) => {
      const th = document.createElement('th');
      th.textContent = header;
      th.setAttribute('scope', 'col');
      headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    // Data rows
    const tbody = document.createElement('tbody');
    const rows = [
      {
        label: 'Precio',
        base: result.base.price,
        scenario: result.scenario.price,
        format: 'currency',
        currency,
      },
      {
        label: 'Costo',
        base: result.base.cost,
        scenario: result.scenario.cost,
        format: 'currency',
        currency,
      },
      {
        label: 'Ganancia',
        base: result.base.profit,
        scenario: result.scenario.profit,
        format: 'currency',
        currency,
      },
      {
        label: 'Margen %',
        base: result.base.marginPercent,
        scenario: result.scenario.marginPercent,
        format: 'percent',
      },
    ];

    rows.forEach((row) => {
      const tr = document.createElement('tr');

      const labelTd = document.createElement('td');
      labelTd.setAttribute('scope', 'row');
      labelTd.textContent = row.label;
      tr.appendChild(labelTd);

      if (this.formatter) {
        const formatted = this.formatter.formatTableRow(row);
        [formatted.base, formatted.scenario, formatted.delta].forEach((value) => {
          const td = document.createElement('td');
          td.textContent = value;
          tr.appendChild(td);
        });
      } else {
        // Fallback formatting
        [row.base, row.scenario].forEach((value) => {
          const td = document.createElement('td');
          td.textContent = value.toFixed(2);
          tr.appendChild(td);
        });
      }

      tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    container.innerHTML = '';
    container.appendChild(table);
  }

  /**
   * Render classification badge
   * @param {string} classification - Classification enum
   * @param {string} containerId - ID of container element
   */
  renderClassificationBadge(classification, containerId = 'classification-badge') {
    const container = document.getElementById(containerId);
    if (!container) return;

    const badge = document.createElement('div');
    badge.className = `classification-badge ${classification}`;

    const icon = document.createElement('span');
    icon.className = 'classification-icon';
    if (this.formatter) {
      icon.textContent = this.formatter.getClassificationIcon(classification);
      badge.textContent = this.formatter.getClassificationText(classification);
    } else {
      badge.textContent = classification;
    }

    container.innerHTML = '';
    container.appendChild(badge);
  }

  /**
   * Render natural language explanation
   * @param {string} explanation - Explanation text from Bedrock
   * @param {string} containerId - ID of container element
   */
  renderExplanation(explanation, containerId = 'explanation') {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (!explanation) {
      container.innerHTML = '';
      return;
    }

    const div = document.createElement('div');
    div.className = 'explanation-text';
    div.setAttribute('role', 'complementary');
    div.setAttribute('aria-label', 'Explicación de resultados');

    // Limit to 1000 characters
    let text = explanation.substring(0, 1000);
    if (explanation.length > 1000) {
      text += '... ';
      const showMore = document.createElement('button');
      showMore.textContent = 'Ver más';
      showMore.className = 'btn-small';
      showMore.onclick = () => {
        div.textContent = explanation;
      };
      div.textContent = text;
      div.appendChild(showMore);
    } else {
      div.textContent = text;
    }

    container.innerHTML = '';
    container.appendChild(div);
  }

  /**
   * Show error message linked to form field
   * @param {string} message - Error message text
   * @param {string} fieldName - Field name for aria-describedby (optional)
   * @param {string} containerId - ID of container element
   */
  showError(message, fieldName = null, containerId = 'error-message') {
    const container = document.getElementById(containerId);
    if (!container) return;

    const errorDiv = document.createElement('div');
    errorDiv.className = 'error-message';
    errorDiv.setAttribute('role', 'alert');
    errorDiv.setAttribute('aria-live', 'assertive');
    errorDiv.id = 'error-' + Math.random().toString(36).substr(2, 9);

    const text = document.createElement('span');
    text.textContent = message;
    errorDiv.appendChild(text);

    container.innerHTML = '';
    container.appendChild(errorDiv);

    // Link error to field if specified
    if (fieldName) {
      const field = document.querySelector(`[name="${fieldName}"]`);
      if (field) {
        field.setAttribute('aria-invalid', 'true');
        field.setAttribute('aria-describedby', errorDiv.id);
      }
    }
  }

  /**
   * Show loading state
   * @param {string} message - Loading message
   * @param {string} containerId - ID of container element
   */
  showLoading(message = 'Calculando...', containerId = 'results-container') {
    const container = document.getElementById(containerId);
    if (!container) return;

    const loader = document.createElement('div');
    loader.className = 'loading-state';

    const spinner = document.createElement('div');
    spinner.className = 'spinner';

    const text = document.createElement('p');
    text.textContent = message;
    text.setAttribute('aria-live', 'polite');

    loader.appendChild(spinner);
    loader.appendChild(text);

    container.innerHTML = '';
    container.appendChild(loader);
  }

  /**
   * Clear all results and messages
   * @param {string} containerId - ID of container element
   */
  clearResults(containerId = 'results-container') {
    const container = document.getElementById(containerId);
    if (container) {
      container.innerHTML = '';
    }
  }

  /**
   * Show result container
   * @param {Object} result - Result contract
   * @param {string} explanation - Optional explanation text
   * @param {string} containerId - ID of container element
   */
  showResults(result, explanation = '', containerId = 'results-container') {
    const container = document.getElementById(containerId);
    if (!container) return;

    const resultDiv = document.createElement('div');
    resultDiv.className = 'result-container';
    resultDiv.setAttribute('role', 'region');
    resultDiv.setAttribute('aria-label', 'Resultados de la simulación');

    // Add classification badge
    if (result.classification) {
      const badgeDiv = document.createElement('div');
      badgeDiv.id = 'temp-classification';
      resultDiv.appendChild(badgeDiv);
    }

    // Add comparison table
    const tableDiv = document.createElement('div');
    tableDiv.id = 'temp-table';
    resultDiv.appendChild(tableDiv);

    // Add explanation if available
    if (explanation) {
      const explDiv = document.createElement('div');
      explDiv.id = 'temp-explanation';
      resultDiv.appendChild(explDiv);
    }

    container.innerHTML = '';
    container.appendChild(resultDiv);

    // Now render components into temp divs
    if (result.classification) {
      this.renderClassificationBadge(result.classification, 'temp-classification');
    }
    this.renderComparisonTable(result, 'temp-table');
    if (explanation) {
      this.renderExplanation(explanation, 'temp-explanation');
    }

    // Announce to screen readers
    this.announceToScreenReader('Resultados calculados', 'polite');
  }

  /**
   * Announce message to screen readers via aria-live region
   * @param {string} message - Message to announce
   * @param {string} polarity - 'polite' or 'assertive'
   */
  announceToScreenReader(message, polarity = 'polite') {
    let region = document.getElementById('sr-live-region');
    if (!region) {
      region = document.createElement('div');
      region.id = 'sr-live-region';
      region.className = 'sr-only';
      region.setAttribute('aria-live', polarity);
      region.setAttribute('aria-atomic', 'true');
      document.body.appendChild(region);
    }

    region.setAttribute('aria-live', polarity);
    region.textContent = message;
  }

  /**
   * Set focus to results for screen readers
   */
  focusResults(containerId = 'results-container') {
    const container = document.getElementById(containerId);
    if (container) {
      container.setAttribute('tabindex', '-1');
      container.focus();
      container.removeAttribute('tabindex');
    }
  }

  /**
   * Link error message to form field
   * @param {string} fieldId - Field ID
   * @param {string} errorId - Error message ID
   */
  linkErrorToField(fieldId, errorId) {
    const field = document.getElementById(fieldId);
    if (field) {
      field.setAttribute('aria-describedby', errorId);
      field.setAttribute('aria-invalid', 'true');
    }
  }

  /**
   * Mark field as invalid
   * @param {string} fieldId - Field ID
   * @param {boolean} isInvalid - True to mark invalid, false to clear
   */
  markFieldInvalid(fieldId, isInvalid = true) {
    const field = document.getElementById(fieldId);
    if (field) {
      if (isInvalid) {
        field.setAttribute('aria-invalid', 'true');
        field.classList.add('invalid');
      } else {
        field.setAttribute('aria-invalid', 'false');
        field.classList.remove('invalid');
      }
    }
  }

  /**
   * Show fallback form for Bedrock unavailability
   */
  showFormFallback() {
    const fallbackForm = document.getElementById('form-fallback');
    if (fallbackForm) {
      fallbackForm.classList.remove('hidden');
      this.announceToScreenReader(
        'El servicio de interpretación no está disponible. Por favor, use el formulario manual.',
        'polite'
      );
    }
  }

  /**
   * Hide fallback form
   */
  hideFormFallback() {
    const fallbackForm = document.getElementById('form-fallback');
    if (fallbackForm) {
      fallbackForm.classList.add('hidden');
    }
  }
}

// Export for use in modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = UIController;
}
