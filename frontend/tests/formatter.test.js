/**
 * Tests for frontend/src/js/formatter.js
 *
 * Covers: Req-3 AC-5 (margin_percent with 1 decimal + %)
 *         RF-03 (currency display with 2 decimal places)
 */

const {
  formatCurrency,
  formatPercent,
  formatDelta,
  formatTableRow,
} = require('../src/js/formatter');

// ---------------------------------------------------------------------------
// formatCurrency
// ---------------------------------------------------------------------------
describe('formatCurrency', () => {
  test('formats zero as ARS currency', () => {
    const result = formatCurrency(0);
    // Should contain "0,00" and a $ symbol
    expect(result).toMatch(/\$/);
    expect(result).toMatch(/0,00/);
  });

  test('formats 2500 in ARS style (dot thousands, comma decimal)', () => {
    const result = formatCurrency(2500);
    // Expected format: $ 2.500,00
    expect(result).toMatch(/2\.500,00/);
  });

  test('formats 1000000 with correct thousands grouping', () => {
    const result = formatCurrency(1000000);
    // Should contain 1.000.000,00
    expect(result).toMatch(/1\.000\.000,00/);
  });

  test('formats negative values', () => {
    const result = formatCurrency(-500);
    // Should have a minus sign and 500,00
    expect(result).toMatch(/-/);
    expect(result).toMatch(/500,00/);
  });

  test('returns em-dash for NaN', () => {
    expect(formatCurrency(NaN)).toBe('—');
  });

  test('returns em-dash for non-numeric input', () => {
    expect(formatCurrency('abc')).toBe('—');
  });

  test('defaults to ARS when no currency specified', () => {
    // Both calls should produce identical output
    expect(formatCurrency(100)).toBe(formatCurrency(100, 'ARS'));
  });
});

// ---------------------------------------------------------------------------
// formatPercent
// ---------------------------------------------------------------------------
describe('formatPercent', () => {
  test('formats integer percentage with 1 decimal place by default', () => {
    expect(formatPercent(46)).toBe('46.0%');
  });

  test('formats decimal percentage with default 1 decimal place', () => {
    expect(formatPercent(46.5)).toBe('46.5%');
  });

  test('respects explicit decimals parameter', () => {
    expect(formatPercent(46.567, 2)).toBe('46.57%');
  });

  test('formats 0% correctly', () => {
    expect(formatPercent(0)).toBe('0.0%');
  });

  test('formats 100% correctly', () => {
    expect(formatPercent(100)).toBe('100.0%');
  });

  test('rounds to specified decimal places', () => {
    expect(formatPercent(32.5, 1)).toBe('32.5%');
  });

  test('returns em-dash for NaN', () => {
    expect(formatPercent(NaN)).toBe('—');
  });

  test('returns em-dash for non-numeric input', () => {
    expect(formatPercent('x')).toBe('—');
  });
});

// ---------------------------------------------------------------------------
// formatDelta
// ---------------------------------------------------------------------------
describe('formatDelta', () => {
  test('positive value has + prefix and positive sign', () => {
    const result = formatDelta(500);
    expect(result.text).toBe('+500');
    expect(result.sign).toBe('positive');
  });

  test('negative value has - prefix and negative sign', () => {
    const result = formatDelta(-500);
    expect(result.text).toBe('-500');
    expect(result.sign).toBe('negative');
  });

  test('zero value returns neutral sign', () => {
    const result = formatDelta(0);
    expect(result.text).toBe('0');
    expect(result.sign).toBe('neutral');
  });

  test('returns object with text and sign properties', () => {
    const result = formatDelta(100);
    expect(result).toHaveProperty('text');
    expect(result).toHaveProperty('sign');
  });

  test('returns em-dash text and neutral sign for NaN', () => {
    const result = formatDelta(NaN);
    expect(result.text).toBe('—');
    expect(result.sign).toBe('neutral');
  });

  test('returns em-dash for non-numeric input', () => {
    const result = formatDelta('abc');
    expect(result.text).toBe('—');
    expect(result.sign).toBe('neutral');
  });
});

// ---------------------------------------------------------------------------
// formatTableRow
// ---------------------------------------------------------------------------
describe('formatTableRow', () => {
  test('returns an object with metric, base, scenario, and delta keys', () => {
    const row = formatTableRow('Margen %', '46.0%', '32.5%', '-13.5%');
    expect(row).toHaveProperty('metric');
    expect(row).toHaveProperty('base');
    expect(row).toHaveProperty('scenario');
    expect(row).toHaveProperty('delta');
  });

  test('preserves metric label', () => {
    const row = formatTableRow('Ganancia', '$ 1.150,00', '$ 650,00', '-$ 500,00');
    expect(row.metric).toBe('Ganancia');
  });

  test('preserves pre-formatted string values unchanged', () => {
    const row = formatTableRow('Precio', '$ 2.500,00', '$ 2.000,00', '-$ 500,00');
    expect(row.base).toBe('$ 2.500,00');
    expect(row.scenario).toBe('$ 2.000,00');
    expect(row.delta).toBe('-$ 500,00');
  });

  test('works with numeric values passed directly', () => {
    const row = formatTableRow('Costo', 1350, 1350, 0);
    expect(row.base).toBe(1350);
    expect(row.scenario).toBe(1350);
    expect(row.delta).toBe(0);
  });

  test('row contains exactly four keys', () => {
    const row = formatTableRow('Test', 'a', 'b', 'c');
    expect(Object.keys(row)).toEqual(['metric', 'base', 'scenario', 'delta']);
  });
});
