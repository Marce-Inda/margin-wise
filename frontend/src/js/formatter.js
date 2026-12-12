/**
 * MarginWise Formatter Utilities
 * Number and currency formatting for displaying financial results
 */

const Formatter = {
  /**
   * Format value as currency
   * @param {number} value - Value to format (in minor currency units)
   * @param {string} currency - Currency code (default: 'ARS')
   * @returns {string} Formatted currency string
   */
  formatCurrency(value, currency = 'ARS') {
    if (typeof value !== 'number' || isNaN(value)) {
      return '—';
    }

    // Convert from minor units to major units (divide by 100 for most currencies)
    const majorValue = value / 100;

    switch (currency) {
      case 'ARS':
        // Argentine Peso format: $ 1.234,56
        return new Intl.NumberFormat('es-AR', {
          style: 'currency',
          currency: 'ARS',
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(majorValue);

      case 'USD':
        // US Dollar format: $1,234.56
        return new Intl.NumberFormat('en-US', {
          style: 'currency',
          currency: 'USD',
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(majorValue);

      case 'EUR':
        // Euro format: €1.234,56
        return new Intl.NumberFormat('de-DE', {
          style: 'currency',
          currency: 'EUR',
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(majorValue);

      default:
        // Generic format with currency code
        return new Intl.NumberFormat('en-US', {
          style: 'currency',
          currency,
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(majorValue);
    }
  },

  /**
   * Format value as percentage
   * @param {number} value - Percentage value (0-100)
   * @param {number} decimals - Number of decimal places (default: 1)
   * @returns {string} Formatted percentage string
   */
  formatPercent(value, decimals = 1) {
    if (typeof value !== 'number' || isNaN(value)) {
      return '—';
    }

    const formatted = value.toFixed(decimals);
    return `${formatted}%`;
  },

  /**
   * Format delta (change) value with sign and indicator
   * @param {number} value - Delta value
   * @param {string} format - Format type ('currency', 'percent', 'number')
   * @param {string} currency - Currency code (if format is 'currency')
   * @returns {string} Formatted delta with sign
   */
  formatDelta(value, format = 'number', currency = 'ARS') {
    if (typeof value !== 'number' || isNaN(value)) {
      return '—';
    }

    let formattedValue;
    switch (format) {
      case 'currency':
        formattedValue = this.formatCurrency(value, currency);
        break;
      case 'percent':
        formattedValue = this.formatPercent(value);
        break;
      default:
        formattedValue = value.toFixed(2);
    }

    const sign = value > 0 ? '+' : value < 0 ? '' : '±';
    return `${sign}${formattedValue}`;
  },

  /**
   * Format table row with base, scenario, and delta values
   * @param {Object} row - Row data
   * @param {string} row.label - Row label
   * @param {number} row.base - Base value
   * @param {number} row.scenario - Scenario value
   * @param {string} row.format - Format type ('currency', 'percent', 'number')
   * @param {string} row.currency - Currency code (optional)
   * @returns {Object} Formatted row ready for display
   */
  formatTableRow(row) {
    const {
      label,
      base,
      scenario,
      format = 'number',
      currency = 'ARS',
    } = row;

    let baseFormatted, scenarioFormatted, deltaFormatted;

    switch (format) {
      case 'currency':
        baseFormatted = this.formatCurrency(base, currency);
        scenarioFormatted = this.formatCurrency(scenario, currency);
        deltaFormatted = this.formatDelta(scenario - base, 'currency', currency);
        break;
      case 'percent':
        baseFormatted = this.formatPercent(base);
        scenarioFormatted = this.formatPercent(scenario);
        deltaFormatted = this.formatDelta(scenario - base, 'percent');
        break;
      default:
        baseFormatted = base.toFixed(2);
        scenarioFormatted = scenario.toFixed(2);
        deltaFormatted = this.formatDelta(scenario - base, 'number');
    }

    return {
      label,
      base: baseFormatted,
      scenario: scenarioFormatted,
      delta: deltaFormatted,
      deltaValue: scenario - base,
      improvement: scenario > base,
    };
  },

  /**
   * Format result contract for display
   * @param {Object} result - Result contract from API
   * @returns {Object} Display-ready result
   */
  formatResult(result) {
    if (!result) return null;

    const currency = result.base?.currency || 'ARS';

    return {
      classification: result.classification,
      base: {
        price: this.formatCurrency(result.base?.price, currency),
        cost: this.formatCurrency(result.base?.cost, currency),
        profit: this.formatCurrency(result.base?.profit, currency),
        marginPercent: this.formatPercent(result.base?.marginPercent),
      },
      scenario: {
        price: this.formatCurrency(result.scenario?.price, currency),
        cost: this.formatCurrency(result.scenario?.cost, currency),
        profit: this.formatCurrency(result.scenario?.profit, currency),
        marginPercent: this.formatPercent(result.scenario?.marginPercent),
      },
      delta: {
        profitPerUnit: this.formatDelta(
          result.delta?.profitPerUnit,
          'currency',
          currency
        ),
        marginPoints: this.formatDelta(result.delta?.marginPoints, 'percent'),
      },
    };
  },

  /**
   * Get display text for classification
   * @param {string} classification - Classification enum
   * @returns {string} Display text
   */
  getClassificationText(classification) {
    switch (classification) {
      case 'profitable':
        return 'Rentable';
      case 'profitable_reduced_margin':
        return 'Rentable (margen reducido)';
      case 'unprofitable':
        return 'No rentable';
      default:
        return 'Desconocido';
    }
  },

  /**
   * Get CSS class for classification styling
   * @param {string} classification - Classification enum
   * @returns {string} CSS class name
   */
  getClassificationClass(classification) {
    switch (classification) {
      case 'profitable':
        return 'profitable';
      case 'profitable_reduced_margin':
        return 'profitable_reduced_margin';
      case 'unprofitable':
        return 'unprofitable';
      default:
        return '';
    }
  },

  /**
   * Get icon for classification
   * @param {string} classification - Classification enum
   * @returns {string} Icon unicode character
   */
  getClassificationIcon(classification) {
    switch (classification) {
      case 'profitable':
        return '✓';
      case 'profitable_reduced_margin':
        return '⚠';
      case 'unprofitable':
        return '✗';
      default:
        return '?';
    }
  },
};

// Export for use in modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = Formatter;
}
