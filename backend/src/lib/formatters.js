/**
 * formatters.js
 * Output formatting functions for currency, percentages, and results
 * 
 * This module handles formatting of financial calculations for display,
 * including currency formatting, percentage formatting, and Result_Contract
 * generation. All formatting uses fixed-point arithmetic via Decimal.js
 * to avoid rounding errors.
 * 
 * Requirements:
 * - RF-03: Margin Percentage Calculation
 * - Req-3 AC-5: Display margin with 1 decimal place
 * - RNF-02: Traceability - timestamp and formula version in results
 */

const Decimal = require('decimal.js');

/**
 * Currency symbol mapping by ISO code
 */
const CURRENCY_SYMBOLS = {
  ARS: 'ARS',
  USD: '$',
  EUR: '€'
};

/**
 * Thousands and decimal separators for Argentine Peso (default)
 * ARS: 2.500,00 (thousands: dot, decimal: comma)
 * USD: 2,500.00 (thousands: comma, decimal: dot)
 */
const LOCALE_SEPARATORS = {
  ARS: { thousands: '.', decimal: ',' },
  USD: { thousands: ',', decimal: '.' },
  EUR: { thousands: '.', decimal: ',' }
};

/**
 * Rounds a Decimal value to specified number of decimal places
 * 
 * @param {Decimal|number|string} value - Value to round
 * @param {number} decimals - Number of decimal places
 * @returns {Decimal} Rounded Decimal value
 * 
 * Example: roundDecimal(46.567, 1) -> Decimal("46.6")
 */
function roundDecimal(value, decimals) {
  const decimal = new Decimal(value);
  return decimal.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
}

/**
 * Formats a currency value with symbol and thousands separator
 * 
 * @param {Decimal|number|string} value - Numeric value to format
 * @param {string} currency - ISO 4217 currency code (ARS, USD, EUR)
 * @param {number} precision - Decimal places (1-2, default 2)
 * @returns {string} Formatted string with currency symbol and separators
 * 
 * Examples:
 * - formatCurrency(2500, "ARS", 2) -> "ARS 2.500,00"
 * - formatCurrency(100.5, "USD", 2) -> "$100.50"
 * - formatCurrency(1200.1, "ARS", 1) -> "ARS 1.200,1"
 * 
 * Uses Decimal.js to ensure no floating-point rounding errors
 * Requirements: RF-03, Req-3 AC-5
 */
function formatCurrency(value, currency = 'ARS', precision = 2) {
  if (precision < 1 || precision > 2) {
    throw new Error('Precision must be between 1 and 2');
  }

  const decimal = new Decimal(value);
  const rounded = decimal.toDecimalPlaces(precision, Decimal.ROUND_HALF_UP);
  const symbol = CURRENCY_SYMBOLS[currency] || currency;
  const separators = LOCALE_SEPARATORS[currency] || LOCALE_SEPARATORS.ARS;

  // Convert to string and split into integer and decimal parts
  const [integerPart, decimalPart] = rounded.toString().split('.');

  // Add thousands separator to integer part
  const withThousands = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, separators.thousands);

  // Build final string with decimal part
  const decimalPlaces = decimalPart ? decimalPart.padEnd(precision, '0').slice(0, precision) : '0'.repeat(precision);
  const formatted = `${withThousands}${separators.decimal}${decimalPlaces}`;

  return `${symbol} ${formatted}`;
}

/**
 * Formats a percentage value with % symbol
 * 
 * @param {Decimal|number|string} value - Numeric value (e.g., 46.567)
 * @param {number} decimals - Decimal places to display (default 1)
 * @returns {string} Formatted string with % symbol
 * 
 * Examples:
 * - formatPercent(46.567, 1) -> "46.6%"
 * - formatPercent(20, 1) -> "20.0%"
 * - formatPercent(5.5, 2) -> "5.50%"
 * 
 * Requirements: Req-3 AC-5 (display with 1 decimal place)
 */
function formatPercent(value, decimals = 1) {
  const decimal = new Decimal(value);
  const rounded = decimal.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
  
  // Ensure we always show the requested decimal places
  const formatted = rounded.toFixed(decimals);
  
  return `${formatted}%`;
}

/**
 * Formats a delta (change) value with +/- sign and currency
 * 
 * @param {Decimal|number|string} value - Delta value (positive or negative)
 * @param {string} currency - ISO 4217 currency code (default "ARS")
 * @returns {string} Formatted string with sign and currency
 * 
 * Examples:
 * - formatDelta(-500, "ARS") -> "-ARS 500,00"
 * - formatDelta(150, "ARS") -> "+ARS 150,00"
 * - formatDelta(0, "USD") -> "+$0.00"
 * 
 * Note: Return value includes sign but not the leading space from currency symbol
 */
function formatDelta(value, currency = 'ARS') {
  const decimal = new Decimal(value);
  const isNegative = decimal.isNegative();
  const absoluteValue = decimal.absoluteValue();
  
  // Format the absolute value
  const formatted = formatCurrency(absoluteValue, currency, 2);
  
  // Replace "ARS " or "$" etc with just the symbol for compact display
  const symbol = CURRENCY_SYMBOLS[currency] || currency;
  const cleanFormatted = formatted.replace(/^[A-Z]+ /, '');
  
  const sign = isNegative ? '-' : '+';
  return `${sign}${cleanFormatted}`;
}

/**
 * Formats a margin delta (percentage points)
 * 
 * @param {Decimal|number|string} value - Margin delta in percentage points
 * @returns {string} Formatted string with +/- and "pp" suffix
 * 
 * Examples:
 * - formatMarginDelta(-13.5) -> "-13.5pp"
 * - formatMarginDelta(5) -> "+5.0pp"
 * - formatMarginDelta(0) -> "+0.0pp"
 * 
 * Note: "pp" = percentage points (distinction from % which is relative)
 */
function formatMarginDelta(value) {
  const decimal = new Decimal(value);
  const isNegative = decimal.isNegative();
  const absoluteValue = decimal.absoluteValue();
  
  // Round to 1 decimal place
  const rounded = absoluteValue.toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
  const formatted = rounded.toFixed(1);
  
  const sign = isNegative ? '-' : '+';
  return `${sign}${formatted}pp`;
}

/**
 * Validates a Result_Contract object structure and required fields
 * 
 * @param {Object} result - Result_Contract object to validate
 * @returns {Object} { valid: boolean, errors: array of error messages }
 * 
 * Checks:
 * - Required top-level fields: base, scenario, delta, classification, formulaVersion
 * - Required base fields: price, cost, profit, marginPercent
 * - Required scenario fields: price, cost, profit, marginPercent
 * - Required delta fields: profitPerUnit, marginPoints
 * - Valid classification: "profitable", "profitable_reduced_margin", or "unprofitable"
 * 
 * Requirements: RNF-02 (Traceability)
 */
function validateResultContract(result) {
  const errors = [];

  // Check required top-level fields
  if (!result || typeof result !== 'object') {
    return { valid: false, errors: ['Result must be an object'] };
  }

  if (!result.base) {
    errors.push('Missing required field: base');
  }
  if (!result.scenario) {
    errors.push('Missing required field: scenario');
  }
  if (!result.delta) {
    errors.push('Missing required field: delta');
  }
  if (!result.classification) {
    errors.push('Missing required field: classification');
  }
  if (!result.formulaVersion) {
    errors.push('Missing required field: formulaVersion');
  }

  // Validate classification enum
  const validClassifications = ['profitable', 'profitable_reduced_margin', 'unprofitable'];
  if (result.classification && !validClassifications.includes(result.classification)) {
    errors.push(`Invalid classification: ${result.classification}. Must be one of: ${validClassifications.join(', ')}`);
  }

  // Validate base fields
  if (result.base) {
    const baseFields = ['price', 'cost', 'profit', 'marginPercent'];
    for (const field of baseFields) {
      if (!(field in result.base)) {
        errors.push(`Missing required field in base: ${field}`);
      }
    }
  }

  // Validate scenario fields
  if (result.scenario) {
    const scenarioFields = ['price', 'cost', 'profit', 'marginPercent'];
    for (const field of scenarioFields) {
      if (!(field in result.scenario)) {
        errors.push(`Missing required field in scenario: ${field}`);
      }
    }
  }

  // Validate delta fields
  if (result.delta) {
    const deltaFields = ['profitPerUnit', 'marginPoints'];
    for (const field of deltaFields) {
      if (!(field in result.delta)) {
        errors.push(`Missing required field in delta: ${field}`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Creates a Result_Contract JSON structure
 * 
 * @param {Object} base - Base scenario object { price, cost, profit, marginPercent, currency }
 * @param {Object} scenario - Simulated scenario object { price, cost, profit, marginPercent }
 * @param {Object} delta - Delta object { profitPerUnit, marginPoints }
 * @param {string} classification - Rentability classification
 * @param {Object} thresholds - Rentability thresholds { safe, caution }
 * @param {string} formulaVersion - Formula version (default "1.0")
 * @returns {Object} Complete Result_Contract JSON
 * 
 * Structure includes:
 * - base: Current product state
 * - scenario: Simulated state
 * - delta: Changes between base and scenario
 * - classification: Profitability category
 * - thresholdsUsed: Thresholds that determined classification
 * - formulaVersion: Version for future compatibility
 * - timestamp: ISO 8601 timestamp
 * 
 * All numeric values are properly formatted with 2 decimal places (currency)
 * or 1 decimal place (percentages) for display.
 * 
 * Requirements: RF-03, Req-3 AC-5, RNF-02
 * 
 * Example:
 * const result = createResultContract(
 *   { price: 2500, cost: 1350, profit: 1150, marginPercent: 46.0, currency: "ARS" },
 *   { price: 2000, cost: 1350, profit: 650, marginPercent: 32.5 },
 *   { profitPerUnit: -500, marginPoints: -13.5 },
 *   "profitable_reduced_margin",
 *   { safe: 40, caution: 20 }
 * )
 */
function createResultContract(base, scenario, delta, classification, thresholds, formulaVersion = '1.0') {
  if (!base || !scenario || !delta) {
    throw new Error('base, scenario, and delta objects are required');
  }

  if (!['profitable', 'profitable_reduced_margin', 'unprofitable'].includes(classification)) {
    throw new Error(`Invalid classification: ${classification}`);
  }

  const currency = base.currency || 'ARS';

  // Build the Result_Contract with rounded/formatted values for display
  const resultContract = {
    base: {
      price: new Decimal(base.price).toNumber(),
      cost: new Decimal(base.cost).toNumber(),
      profit: new Decimal(base.profit).toNumber(),
      marginPercent: roundDecimal(base.marginPercent, 2).toNumber(),
      currency
    },
    scenario: {
      price: new Decimal(scenario.price).toNumber(),
      cost: new Decimal(scenario.cost).toNumber(),
      profit: new Decimal(scenario.profit).toNumber(),
      marginPercent: roundDecimal(scenario.marginPercent, 2).toNumber()
    },
    delta: {
      profitPerUnit: roundDecimal(delta.profitPerUnit, 2).toNumber(),
      marginPoints: roundDecimal(delta.marginPoints, 2).toNumber()
    },
    classification,
    thresholdsUsed: {
      safe: thresholds.safe || 40,
      caution: thresholds.caution || 20
    },
    formulaVersion,
    timestamp: new Date().toISOString()
  };

  // Validate the contract before returning
  const validation = validateResultContract(resultContract);
  if (!validation.valid) {
    throw new Error(`Invalid Result_Contract: ${validation.errors.join('; ')}`);
  }

  return resultContract;
}

module.exports = {
  formatCurrency,
  formatPercent,
  formatDelta,
  formatMarginDelta,
  createResultContract,
  validateResultContract,
  roundDecimal
};
