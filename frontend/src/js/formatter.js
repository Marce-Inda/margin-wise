/**
 * MarginWise Formatter Utilities
 * Currency and number formatting for displaying financial results.
 *
 * All functions accept pre-calculated numeric values and only handle display formatting.
 * No floating-point arithmetic is performed here.
 *
 * See RF-03: Result_Contract display, Req-3 AC-5: margin_percent display
 */

/**
 * Format a numeric value as currency.
 * ARS uses dot (.) as thousands separator and comma (,) as decimal separator.
 *
 * @param {number} value - The monetary value (e.g. 2500 for ARS $2500)
 * @param {string} [currency='ARS'] - ISO 4217 currency code
 * @returns {string} Formatted string, e.g. "$ 2.500,00"
 */
function formatCurrency(value, currency = 'ARS') {
  if (typeof value !== 'number' || isNaN(value)) {
    return '—';
  }

  switch (currency) {
    case 'ARS':
      // es-AR locale: dot thousands separator, comma decimal separator, $ symbol
      return new Intl.NumberFormat('es-AR', {
        style: 'currency',
        currency: 'ARS',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(value);

    case 'USD':
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(value);

    default:
      return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(value);
  }
}

/**
 * Format a numeric value as a percentage string.
 *
 * @param {number} value - Percentage value in 0–100 range (e.g. 46.5)
 * @param {number} [decimals=1] - Number of decimal places
 * @returns {string} Formatted string, e.g. "46.5%"
 */
function formatPercent(value, decimals = 1) {
  if (typeof value !== 'number' || isNaN(value)) {
    return '—';
  }
  return `${value.toFixed(decimals)}%`;
}

/**
 * Format a delta (change) value with an explicit +/- prefix.
 *
 * @param {number} value - The delta value (can be positive, negative, or zero)
 * @returns {{ text: string, sign: 'positive' | 'negative' | 'neutral' }}
 *   - `text`: the formatted string with sign prefix, e.g. "+500" or "-500"
 *   - `sign`: CSS class hint indicating direction
 */
function formatDelta(value) {
  if (typeof value !== 'number' || isNaN(value)) {
    return { text: '—', sign: 'neutral' };
  }

  if (value > 0) {
    return { text: `+${value}`, sign: 'positive' };
  } else if (value < 0) {
    return { text: `${value}`, sign: 'negative' };
  } else {
    return { text: `${value}`, sign: 'neutral' };
  }
}

/**
 * Build a plain object representing one comparison table row.
 * Values are passed pre-formatted (or as raw numbers); this function
 * assembles them into a consistent shape for rendering.
 *
 * @param {string} metric - Row label (e.g. "Margen %")
 * @param {*} baseValue - Value for the base column (number or already-formatted string)
 * @param {*} scenarioValue - Value for the scenario column
 * @param {*} deltaValue - Value for the delta column
 * @returns {{ metric: string, base: *, scenario: *, delta: * }}
 */
function formatTableRow(metric, baseValue, scenarioValue, deltaValue) {
  return {
    metric,
    base: baseValue,
    scenario: scenarioValue,
    delta: deltaValue,
  };
}

// CommonJS interop for Jest and Node.js environments.
// When consumed by a bundler (Webpack, Rollup, esbuild) or via <script type="module">
// the bundler resolves these exports automatically.
/* eslint-disable no-undef */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { formatCurrency, formatPercent, formatDelta, formatTableRow };
} else {
  // Fallback: attach to globalThis for plain browser usage without a bundler
  globalThis.MarginWiseFormatter = { formatCurrency, formatPercent, formatDelta, formatTableRow };
}
