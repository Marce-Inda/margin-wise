/**
 * formatters.test.js
 * Unit tests for output formatting functions
 * 
 * Tests cover:
 * - Currency formatting with thousands separators
 * - Percentage formatting with correct decimal places
 * - Delta and margin delta formatting with signs
 * - Result_Contract creation and validation
 * - Decimal rounding for precision
 * 
 * Requirements: RF-03, Req-3 AC-5, RNF-02
 */

const {
  formatCurrency,
  formatPercent,
  formatDelta,
  formatMarginDelta,
  createResultContract,
  validateResultContract,
  roundDecimal
} = require('../../src/lib/formatters');

const Decimal = require('decimal.js');

describe('formatters.js - Output Formatting', () => {
  
  describe('roundDecimal', () => {
    it('should round decimal values to specified precision', () => {
      expect(roundDecimal(46.567, 1).toNumber()).toBe(46.6);
      expect(roundDecimal(46.567, 2).toNumber()).toBe(46.57);
      expect(roundDecimal(46.5, 1).toNumber()).toBe(46.5);
    });

    it('should use ROUND_HALF_UP for consistent rounding', () => {
      expect(roundDecimal(1.25, 1).toNumber()).toBe(1.3); // Round half up
      expect(roundDecimal(1.15, 1).toNumber()).toBe(1.2); // Round half up
    });

    it('should handle Decimal input', () => {
      const decimal = new Decimal('46.567');
      expect(roundDecimal(decimal, 1).toNumber()).toBe(46.6);
    });

    it('should handle string input', () => {
      expect(roundDecimal('46.567', 1).toNumber()).toBe(46.6);
    });
  });

  describe('formatCurrency', () => {
    it('should format ARS currency with thousands separator and comma decimal', () => {
      // 2500 ARS -> "ARS 2.500,00"
      expect(formatCurrency(2500, 'ARS', 2)).toBe('ARS 2.500,00');
    });

    it('should format USD currency with comma thousands separator and dot decimal', () => {
      // 2500 USD -> "$2,500.00"
      expect(formatCurrency(2500, 'USD', 2)).toBe('$ 2,500.00');
    });

    it('should format EUR currency', () => {
      expect(formatCurrency(2500, 'EUR', 2)).toBe('€ 2.500,00');
    });

    it('should respect precision parameter (1-2 decimal places)', () => {
      expect(formatCurrency(100.5, 'ARS', 2)).toBe('ARS 100,50');
      expect(formatCurrency(100.5, 'ARS', 1)).toBe('ARS 100,5');
    });

    it('should use ARS as default currency', () => {
      expect(formatCurrency(2500)).toBe('ARS 2.500,00');
    });

    it('should use 2 decimal places as default precision', () => {
      expect(formatCurrency(2500, 'ARS')).toBe('ARS 2.500,00');
    });

    it('should handle large numbers with multiple thousands separators', () => {
      expect(formatCurrency(1234567, 'ARS', 2)).toBe('ARS 1.234.567,00');
    });

    it('should handle small numbers without thousands separator', () => {
      expect(formatCurrency(99, 'ARS', 2)).toBe('ARS 99,00');
    });

    it('should round to specified precision', () => {
      expect(formatCurrency(100.567, 'ARS', 2)).toBe('ARS 100,57');
      expect(formatCurrency(100.567, 'ARS', 1)).toBe('ARS 100,6');
    });

    it('should throw error for invalid precision', () => {
      expect(() => formatCurrency(100, 'ARS', 0)).toThrow('Precision must be between 1 and 2');
      expect(() => formatCurrency(100, 'ARS', 3)).toThrow('Precision must be between 1 and 2');
    });

    it('should handle Decimal input', () => {
      const decimal = new Decimal('2500');
      expect(formatCurrency(decimal, 'ARS', 2)).toBe('ARS 2.500,00');
    });

    it('should handle zero value', () => {
      expect(formatCurrency(0, 'ARS', 2)).toBe('ARS 0,00');
    });

    it('should handle negative values', () => {
      expect(formatCurrency(-2500, 'ARS', 2)).toBe('ARS -2.500,00');
    });
  });

  describe('formatPercent', () => {
    it('should format percentage with % symbol', () => {
      expect(formatPercent(46.567, 1)).toBe('46.6%');
    });

    it('should format with 1 decimal place by default', () => {
      expect(formatPercent(46.567)).toBe('46.6%');
      expect(formatPercent(20)).toBe('20.0%');
    });

    it('should respect decimals parameter', () => {
      expect(formatPercent(46.567, 1)).toBe('46.6%');
      expect(formatPercent(46.567, 2)).toBe('46.57%');
      expect(formatPercent(5.5, 2)).toBe('5.50%');
    });

    it('should round using ROUND_HALF_UP', () => {
      expect(formatPercent(46.65, 1)).toBe('46.7%');
      expect(formatPercent(46.64, 1)).toBe('46.6%');
    });

    it('should handle zero', () => {
      expect(formatPercent(0, 1)).toBe('0.0%');
    });

    it('should handle negative values', () => {
      expect(formatPercent(-10.5, 1)).toBe('-10.5%');
    });

    it('should handle Decimal input', () => {
      const decimal = new Decimal('46.567');
      expect(formatPercent(decimal, 1)).toBe('46.6%');
    });
  });

  describe('formatDelta', () => {
    it('should format negative delta with minus sign', () => {
      expect(formatDelta(-500, 'ARS')).toBe('-500,00');
    });

    it('should format positive delta with plus sign', () => {
      expect(formatDelta(150, 'ARS')).toBe('+150,00');
    });

    it('should format zero as positive', () => {
      expect(formatDelta(0, 'ARS')).toBe('+0,00');
    });

    it('should use ARS as default currency', () => {
      expect(formatDelta(-500)).toBe('-500,00');
    });

    it('should handle large positive deltas', () => {
      expect(formatDelta(1500, 'ARS')).toBe('+1.500,00');
    });

    it('should handle large negative deltas', () => {
      expect(formatDelta(-1500, 'ARS')).toBe('-1.500,00');
    });

    it('should format USD currency correctly', () => {
      expect(formatDelta(150, 'USD')).toBe('+$ 150.00');
      expect(formatDelta(-150, 'USD')).toBe('-$ 150.00');
    });

    it('should round to 2 decimal places', () => {
      expect(formatDelta(100.567, 'ARS')).toBe('+100,57');
      expect(formatDelta(-100.567, 'ARS')).toBe('-100,57');
    });

    it('should handle Decimal input', () => {
      const decimal = new Decimal('-500');
      expect(formatDelta(decimal, 'ARS')).toBe('-500,00');
    });
  });

  describe('formatMarginDelta', () => {
    it('should format negative margin delta with minus sign and pp suffix', () => {
      expect(formatMarginDelta(-13.5)).toBe('-13.5pp');
    });

    it('should format positive margin delta with plus sign and pp suffix', () => {
      expect(formatMarginDelta(5)).toBe('+5.0pp');
    });

    it('should format zero as positive', () => {
      expect(formatMarginDelta(0)).toBe('+0.0pp');
    });

    it('should round to 1 decimal place', () => {
      expect(formatMarginDelta(5.567)).toBe('+5.6pp');
      expect(formatMarginDelta(-13.567)).toBe('-13.6pp');
    });

    it('should handle Decimal input', () => {
      const decimal = new Decimal('-13.5');
      expect(formatMarginDelta(decimal)).toBe('-13.5pp');
    });

    it('should use ROUND_HALF_UP', () => {
      expect(formatMarginDelta(5.55)).toBe('+5.6pp');
      expect(formatMarginDelta(5.54)).toBe('+5.5pp');
    });
  });

  describe('validateResultContract', () => {
    const validContract = {
      base: {
        price: 2500,
        cost: 1350,
        profit: 1150,
        marginPercent: 46.0,
        currency: 'ARS'
      },
      scenario: {
        price: 2000,
        cost: 1350,
        profit: 650,
        marginPercent: 32.5
      },
      delta: {
        profitPerUnit: -500,
        marginPoints: -13.5
      },
      classification: 'profitable_reduced_margin',
      thresholdsUsed: {
        safe: 40,
        caution: 20
      },
      formulaVersion: '1.0',
      timestamp: new Date().toISOString()
    };

    it('should validate a correct Result_Contract', () => {
      const result = validateResultContract(validContract);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should detect missing base field', () => {
      const contract = { ...validContract };
      delete contract.base;
      const result = validateResultContract(contract);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('base'))).toBe(true);
    });

    it('should detect missing scenario field', () => {
      const contract = { ...validContract };
      delete contract.scenario;
      const result = validateResultContract(contract);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('scenario'))).toBe(true);
    });

    it('should detect missing delta field', () => {
      const contract = { ...validContract };
      delete contract.delta;
      const result = validateResultContract(contract);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('delta'))).toBe(true);
    });

    it('should detect missing classification field', () => {
      const contract = { ...validContract };
      delete contract.classification;
      const result = validateResultContract(contract);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('classification'))).toBe(true);
    });

    it('should detect missing formulaVersion field', () => {
      const contract = { ...validContract };
      delete contract.formulaVersion;
      const result = validateResultContract(contract);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('formulaVersion'))).toBe(true);
    });

    it('should validate classification enum values', () => {
      const contract = { ...validContract, classification: 'invalid' };
      const result = validateResultContract(contract);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('Invalid classification'))).toBe(true);
    });

    it('should detect missing base subfields', () => {
      const contract = JSON.parse(JSON.stringify(validContract));
      delete contract.base.marginPercent;
      const result = validateResultContract(contract);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('marginPercent'))).toBe(true);
    });

    it('should detect missing scenario subfields', () => {
      const contract = JSON.parse(JSON.stringify(validContract));
      delete contract.scenario.profit;
      const result = validateResultContract(contract);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('profit'))).toBe(true);
    });

    it('should detect missing delta subfields', () => {
      const contract = JSON.parse(JSON.stringify(validContract));
      delete contract.delta.marginPoints;
      const result = validateResultContract(contract);
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('marginPoints'))).toBe(true);
    });

    it('should handle null input', () => {
      const result = validateResultContract(null);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should validate all three classification types', () => {
      const contract1 = JSON.parse(JSON.stringify(validContract));
      contract1.classification = 'profitable';
      expect(validateResultContract(contract1).valid).toBe(true);

      const contract2 = JSON.parse(JSON.stringify(validContract));
      contract2.classification = 'profitable_reduced_margin';
      expect(validateResultContract(contract2).valid).toBe(true);

      const contract3 = JSON.parse(JSON.stringify(validContract));
      contract3.classification = 'unprofitable';
      expect(validateResultContract(contract3).valid).toBe(true);
    });
  });

  describe('createResultContract', () => {
    const baseData = {
      price: 2500,
      cost: 1350,
      profit: 1150,
      marginPercent: 46.0,
      currency: 'ARS'
    };

    const scenarioData = {
      price: 2000,
      cost: 1350,
      profit: 650,
      marginPercent: 32.5
    };

    const deltaData = {
      profitPerUnit: -500,
      marginPoints: -13.5
    };

    const thresholds = {
      safe: 40,
      caution: 20
    };

    it('should create a valid Result_Contract', () => {
      const result = createResultContract(
        baseData,
        scenarioData,
        deltaData,
        'profitable_reduced_margin',
        thresholds
      );

      expect(result.base).toBeDefined();
      expect(result.scenario).toBeDefined();
      expect(result.delta).toBeDefined();
      expect(result.classification).toBe('profitable_reduced_margin');
      expect(result.formulaVersion).toBe('1.0');
      expect(result.timestamp).toBeDefined();
      expect(result.thresholdsUsed).toEqual(thresholds);
    });

    it('should include all base fields with correct values', () => {
      const result = createResultContract(
        baseData,
        scenarioData,
        deltaData,
        'profitable',
        thresholds
      );

      expect(result.base.price).toBe(2500);
      expect(result.base.cost).toBe(1350);
      expect(result.base.profit).toBe(1150);
      expect(result.base.marginPercent).toBe(46);
      expect(result.base.currency).toBe('ARS');
    });

    it('should include all scenario fields', () => {
      const result = createResultContract(
        baseData,
        scenarioData,
        deltaData,
        'profitable_reduced_margin',
        thresholds
      );

      expect(result.scenario.price).toBe(2000);
      expect(result.scenario.cost).toBe(1350);
      expect(result.scenario.profit).toBe(650);
      expect(result.scenario.marginPercent).toBe(32.5);
    });

    it('should include delta with rounded values', () => {
      const result = createResultContract(
        baseData,
        scenarioData,
        deltaData,
        'profitable_reduced_margin',
        thresholds
      );

      expect(result.delta.profitPerUnit).toBe(-500);
      expect(result.delta.marginPoints).toBe(-13.5);
    });

    it('should round marginPercent to 2 decimal places', () => {
      const basePrecision = {
        ...baseData,
        marginPercent: 46.567
      };

      const result = createResultContract(
        basePrecision,
        scenarioData,
        deltaData,
        'profitable',
        thresholds
      );

      expect(result.base.marginPercent).toBe(46.57);
    });

    it('should use formula version 1.0 by default', () => {
      const result = createResultContract(
        baseData,
        scenarioData,
        deltaData,
        'profitable',
        thresholds
      );

      expect(result.formulaVersion).toBe('1.0');
    });

    it('should allow custom formula version', () => {
      const result = createResultContract(
        baseData,
        scenarioData,
        deltaData,
        'profitable',
        thresholds,
        '2.0'
      );

      expect(result.formulaVersion).toBe('2.0');
    });

    it('should include current timestamp', () => {
      const beforeCreate = new Date();
      const result = createResultContract(
        baseData,
        scenarioData,
        deltaData,
        'profitable',
        thresholds
      );
      const afterCreate = new Date();

      const resultTime = new Date(result.timestamp);
      expect(resultTime.getTime()).toBeGreaterThanOrEqual(beforeCreate.getTime());
      expect(resultTime.getTime()).toBeLessThanOrEqual(afterCreate.getTime() + 1000);
    });

    it('should validate the created contract', () => {
      const result = createResultContract(
        baseData,
        scenarioData,
        deltaData,
        'profitable',
        thresholds
      );

      const validation = validateResultContract(result);
      expect(validation.valid).toBe(true);
    });

    it('should throw error for invalid classification', () => {
      expect(() => createResultContract(
        baseData,
        scenarioData,
        deltaData,
        'invalid',
        thresholds
      )).toThrow('Invalid classification');
    });

    it('should throw error if base is missing', () => {
      expect(() => createResultContract(
        null,
        scenarioData,
        deltaData,
        'profitable',
        thresholds
      )).toThrow();
    });

    it('should throw error if scenario is missing', () => {
      expect(() => createResultContract(
        baseData,
        null,
        deltaData,
        'profitable',
        thresholds
      )).toThrow();
    });

    it('should throw error if delta is missing', () => {
      expect(() => createResultContract(
        baseData,
        scenarioData,
        null,
        'profitable',
        thresholds
      )).toThrow();
    });

    it('should use ARS as default currency if not specified', () => {
      const baseNoCurrency = {
        price: 2500,
        cost: 1350,
        profit: 1150,
        marginPercent: 46.0
      };

      const result = createResultContract(
        baseNoCurrency,
        scenarioData,
        deltaData,
        'profitable',
        thresholds
      );

      expect(result.base.currency).toBe('ARS');
    });

    it('should include thresholds used in result', () => {
      const result = createResultContract(
        baseData,
        scenarioData,
        deltaData,
        'profitable_reduced_margin',
        { safe: 50, caution: 30 }
      );

      expect(result.thresholdsUsed.safe).toBe(50);
      expect(result.thresholdsUsed.caution).toBe(30);
    });

    it('should handle Decimal input values', () => {
      const baseDec = {
        price: new Decimal('2500'),
        cost: new Decimal('1350'),
        profit: new Decimal('1150'),
        marginPercent: new Decimal('46.0'),
        currency: 'ARS'
      };

      const result = createResultContract(
        baseDec,
        scenarioData,
        deltaData,
        'profitable',
        thresholds
      );

      expect(result.base.price).toBe(2500);
    });

    it('should handle various classification types', () => {
      const classifications = ['profitable', 'profitable_reduced_margin', 'unprofitable'];

      for (const classification of classifications) {
        const result = createResultContract(
          baseData,
          scenarioData,
          deltaData,
          classification,
          thresholds
        );

        expect(result.classification).toBe(classification);
        const validation = validateResultContract(result);
        expect(validation.valid).toBe(true);
      }
    });

    // RNF-02 / Req-3 AC-5: traceability fields
    it('should include all required top-level fields for traceability', () => {
      const result = createResultContract(
        baseData,
        scenarioData,
        deltaData,
        'profitable_reduced_margin',
        thresholds
      );

      expect(result).toHaveProperty('base');
      expect(result).toHaveProperty('scenario');
      expect(result).toHaveProperty('delta');
      expect(result).toHaveProperty('classification');
      expect(result).toHaveProperty('formulaVersion');
      expect(result).toHaveProperty('timestamp');
      expect(result).toHaveProperty('thresholdsUsed');
    });

    it('should return formulaVersion as a string and timestamp in ISO 8601 format', () => {
      const result = createResultContract(
        baseData,
        scenarioData,
        deltaData,
        'profitable',
        thresholds
      );

      expect(typeof result.formulaVersion).toBe('string');
      // ISO 8601 date strings are parseable and produce a valid Date
      const parsed = new Date(result.timestamp);
      expect(parsed.toISOString()).toBe(result.timestamp);
    });

    it('should set thresholdsUsed to exactly the thresholds passed in', () => {
      const customThresholds = { safe: 55, caution: 25 };

      const result = createResultContract(
        baseData,
        scenarioData,
        deltaData,
        'profitable_reduced_margin',
        customThresholds
      );

      expect(result.thresholdsUsed).toEqual(customThresholds);
      expect(result.thresholdsUsed.safe).toBe(55);
      expect(result.thresholdsUsed.caution).toBe(25);
    });
  });

  describe('Integration - Full formatting workflow', () => {
    it('should format a complete scenario with all formatting functions', () => {
      // Create a result contract
      const result = createResultContract(
        {
          price: 2500,
          cost: 1350,
          profit: 1150,
          marginPercent: 46.0,
          currency: 'ARS'
        },
        {
          price: 2000,
          cost: 1350,
          profit: 650,
          marginPercent: 32.5
        },
        {
          profitPerUnit: -500,
          marginPoints: -13.5
        },
        'profitable_reduced_margin',
        { safe: 40, caution: 20 }
      );

      // Format all values for display
      const basePrice = formatCurrency(result.base.price, result.base.currency);
      const baseMargin = formatPercent(result.base.marginPercent);
      const scenarioPrice = formatCurrency(result.scenario.price, result.base.currency);
      const scenarioMargin = formatPercent(result.scenario.marginPercent);
      const profitDelta = formatDelta(result.delta.profitPerUnit, result.base.currency);
      const marginDelta = formatMarginDelta(result.delta.marginPoints);

      // Verify formatted output
      expect(basePrice).toBe('ARS 2.500,00');
      expect(baseMargin).toBe('46.0%');
      expect(scenarioPrice).toBe('ARS 2.000,00');
      expect(scenarioMargin).toBe('32.5%');
      expect(profitDelta).toBe('-500,00');
      expect(marginDelta).toBe('-13.5pp');
    });

    it('should round consistently across multiple operations', () => {
      // Verify determinism - same inputs produce same outputs
      const decimal1 = roundDecimal(46.567, 1);
      const decimal2 = roundDecimal(46.567, 1);
      
      const percent1 = formatPercent(46.567, 1);
      const percent2 = formatPercent(46.567, 1);

      expect(decimal1.toNumber()).toBe(decimal2.toNumber());
      expect(percent1).toBe(percent2);
    });
  });
});
