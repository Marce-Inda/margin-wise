/**
 * rentabilityClassifier.test.js
 *
 * Unit tests for rentability classification logic.
 * Tests all classification functions, threshold loading, and error handling.
 *
 * Validates: RF-09, Req-9 AC-1, Req-9 AC-2, Req-9 AC-3, Req-9 AC-4
 */

const {
  classifyRentability,
  loadThresholds,
  getClassificationDetails,
  getRentabilityTresholdMessage,
  validateClassification,
} = require('./rentabilityClassifier');

// Mock Decimal for testing
class Decimal {
  constructor(value) {
    this.value = Number(value);
  }

  toNumber() {
    return this.value;
  }
}

describe('rentabilityClassifier', () => {
  describe('classifyRentability', () => {
    // Test with default thresholds: safe=40, caution=20
    const thresholds = { safe: 40, caution: 20 };

    describe('classification at safe threshold', () => {
      it('should classify 40% margin as "profitable" (at safe threshold)', () => {
        const result = classifyRentability(40, thresholds);
        expect(result).toBe('profitable');
      });

      it('should classify 41% margin as "profitable" (above safe threshold)', () => {
        const result = classifyRentability(41, thresholds);
        expect(result).toBe('profitable');
      });

      it('should classify 100% margin as "profitable" (well above safe)', () => {
        const result = classifyRentability(100, thresholds);
        expect(result).toBe('profitable');
      });
    });

    describe('classification at caution threshold', () => {
      it('should classify 20% margin as "profitable_reduced_margin" (at caution threshold)', () => {
        const result = classifyRentability(20, thresholds);
        expect(result).toBe('profitable_reduced_margin');
      });

      it('should classify 21% margin as "profitable_reduced_margin" (above caution)', () => {
        const result = classifyRentability(21, thresholds);
        expect(result).toBe('profitable_reduced_margin');
      });

      it('should classify 39% margin as "profitable_reduced_margin" (between thresholds)', () => {
        const result = classifyRentability(39, thresholds);
        expect(result).toBe('profitable_reduced_margin');
      });
    });

    describe('classification below caution threshold', () => {
      it('should classify 19% margin as "unprofitable" (below caution)', () => {
        const result = classifyRentability(19, thresholds);
        expect(result).toBe('unprofitable');
      });

      it('should classify 0% margin as "unprofitable"', () => {
        const result = classifyRentability(0, thresholds);
        expect(result).toBe('unprofitable');
      });

      it('should classify negative margin as "unprofitable"', () => {
        const result = classifyRentability(-10, thresholds);
        expect(result).toBe('unprofitable');
      });
    });

    describe('boundary condition: at threshold goes to higher category', () => {
      it('Requirement AC-4: 40% exactly should be "profitable", not reduced margin', () => {
        const result = classifyRentability(40, thresholds);
        expect(result).toBe('profitable');
        expect(result).not.toBe('profitable_reduced_margin');
      });

      it('Requirement AC-4: 20% exactly should be "profitable_reduced_margin", not unprofitable', () => {
        const result = classifyRentability(20, thresholds);
        expect(result).toBe('profitable_reduced_margin');
        expect(result).not.toBe('unprofitable');
      });
    });

    describe('support for Decimal type', () => {
      it('should handle Decimal type marginPercent', () => {
        const decimalMargin = new Decimal(45.5);
        const result = classifyRentability(decimalMargin, thresholds);
        expect(result).toBe('profitable');
      });

      it('should handle Decimal type at caution threshold', () => {
        const decimalMargin = new Decimal(20);
        const result = classifyRentability(decimalMargin, thresholds);
        expect(result).toBe('profitable_reduced_margin');
      });
    });

    describe('error handling', () => {
      it('should throw error if marginPercent is not a number or Decimal', () => {
        // Note: String '40' converts to number 40 via Number(), so it won't throw
        expect(() => classifyRentability({}, thresholds)).toThrow('Invalid marginPercent');
      });

      it('should throw error if marginPercent is NaN', () => {
        expect(() => classifyRentability(NaN, thresholds)).toThrow('Invalid marginPercent');
      });

      it('should throw error if thresholds is null', () => {
        expect(() => classifyRentability(40, null)).toThrow('Invalid thresholds');
      });

      it('should throw error if thresholds is undefined', () => {
        expect(() => classifyRentability(40, undefined)).toThrow('Invalid thresholds');
      });

      it('should throw error if safe threshold is not a number', () => {
        expect(() => classifyRentability(40, { safe: '40', caution: 20 })).toThrow(
          'safe and caution must be numbers'
        );
      });

      it('should throw error if caution threshold is not a number', () => {
        expect(() => classifyRentability(40, { safe: 40, caution: '20' })).toThrow(
          'safe and caution must be numbers'
        );
      });
    });

    describe('custom thresholds', () => {
      it('should work with custom thresholds', () => {
        const customThresholds = { safe: 50, caution: 25 };
        expect(classifyRentability(50, customThresholds)).toBe('profitable');
        expect(classifyRentability(49, customThresholds)).toBe('profitable_reduced_margin');
        expect(classifyRentability(25, customThresholds)).toBe('profitable_reduced_margin');
        expect(classifyRentability(24, customThresholds)).toBe('unprofitable');
      });
    });
  });

  describe('loadThresholds', () => {
    describe('with environment variables', () => {
      it('should load thresholds from env.RENTABILITY_THRESHOLD_SAFE and env.RENTABILITY_THRESHOLD_CAUTION', () => {
        const env = {
          RENTABILITY_THRESHOLD_SAFE: '50',
          RENTABILITY_THRESHOLD_CAUTION: '25',
        };
        const result = loadThresholds(env);
        expect(result).toEqual({ safe: 50, caution: 25 });
      });

      it('should parse numeric string values', () => {
        const env = {
          RENTABILITY_THRESHOLD_SAFE: '45.5',
          RENTABILITY_THRESHOLD_CAUTION: '22.5',
        };
        const result = loadThresholds(env);
        expect(result).toEqual({ safe: 45.5, caution: 22.5 });
      });

      it('should accept numeric values directly', () => {
        const env = {
          RENTABILITY_THRESHOLD_SAFE: 50,
          RENTABILITY_THRESHOLD_CAUTION: 25,
        };
        const result = loadThresholds(env);
        expect(result).toEqual({ safe: 50, caution: 25 });
      });
    });

    describe('with defaults', () => {
      it('Requirement AC-3: should use defaults safe=40, caution=20 when env is empty', () => {
        const result = loadThresholds({});
        expect(result).toEqual({ safe: 40, caution: 20 });
      });

      it('should use defaults when env is undefined', () => {
        const result = loadThresholds(undefined);
        expect(result).toEqual({ safe: 40, caution: 20 });
      });

      it('should use defaults when env is null', () => {
        const result = loadThresholds(null);
        expect(result).toEqual({ safe: 40, caution: 20 });
      });

      it('should use default safe when only caution is provided', () => {
        const env = { RENTABILITY_THRESHOLD_CAUTION: '15' };
        const result = loadThresholds(env);
        expect(result).toEqual({ safe: 40, caution: 15 });
      });

      it('should use default caution when only safe is provided', () => {
        const env = { RENTABILITY_THRESHOLD_SAFE: '45' };
        const result = loadThresholds(env);
        expect(result).toEqual({ safe: 45, caution: 20 });
      });
    });

    describe('validation: safe > caution > 0', () => {
      it('Requirement AC-2: should throw error if caution is not greater than 0', () => {
        const env = { RENTABILITY_THRESHOLD_CAUTION: '0' };
        expect(() => loadThresholds(env)).toThrow('caution threshold must be greater than 0');
      });

      it('should throw error if caution is negative', () => {
        const env = { RENTABILITY_THRESHOLD_CAUTION: '-5' };
        expect(() => loadThresholds(env)).toThrow('caution threshold must be greater than 0');
      });

      it('Requirement AC-2: should throw error if safe is not greater than caution', () => {
        const env = {
          RENTABILITY_THRESHOLD_SAFE: '20',
          RENTABILITY_THRESHOLD_CAUTION: '20',
        };
        expect(() => loadThresholds(env)).toThrow('must be greater than caution threshold');
      });

      it('should throw error if safe is less than caution', () => {
        const env = {
          RENTABILITY_THRESHOLD_SAFE: '15',
          RENTABILITY_THRESHOLD_CAUTION: '20',
        };
        expect(() => loadThresholds(env)).toThrow('must be greater than caution threshold');
      });

      it('should accept valid threshold relationship: safe > caution > 0', () => {
        const env = {
          RENTABILITY_THRESHOLD_SAFE: '50',
          RENTABILITY_THRESHOLD_CAUTION: '25',
        };
        expect(() => loadThresholds(env)).not.toThrow();
      });
    });

    describe('error handling', () => {
      it('should throw error if safe threshold is not a valid number', () => {
        const env = { RENTABILITY_THRESHOLD_SAFE: 'invalid' };
        expect(() => loadThresholds(env)).toThrow('must be valid numbers');
      });

      it('should throw error if caution threshold is not a valid number', () => {
        const env = { RENTABILITY_THRESHOLD_CAUTION: 'invalid' };
        expect(() => loadThresholds(env)).toThrow('must be valid numbers');
      });
    });
  });

  describe('getClassificationDetails', () => {
    describe('profitable classification', () => {
      it('should return details for "profitable" classification', () => {
        const result = getClassificationDetails('profitable');
        expect(result).toEqual({
          icon: '✓',
          text: 'Rentable',
          color: 'green',
          recommendation: 'Excelente',
        });
      });
    });

    describe('profitable_reduced_margin classification', () => {
      it('should return details for "profitable_reduced_margin" classification', () => {
        const result = getClassificationDetails('profitable_reduced_margin');
        expect(result).toEqual({
          icon: '⚠',
          text: 'Margen Reducido',
          color: 'orange',
          recommendation: 'Precaución',
        });
      });
    });

    describe('unprofitable classification', () => {
      it('should return details for "unprofitable" classification', () => {
        const result = getClassificationDetails('unprofitable');
        expect(result).toEqual({
          icon: '✗',
          text: 'No Rentable',
          color: 'red',
          recommendation: 'No recomendado',
        });
      });
    });

    describe('error handling', () => {
      it('should throw error for invalid classification', () => {
        expect(() => getClassificationDetails('invalid_classification')).toThrow(
          'Invalid classification'
        );
      });

      it('should throw error for null classification', () => {
        expect(() => getClassificationDetails(null)).toThrow('Invalid classification');
      });

      it('should throw error for undefined classification', () => {
        expect(() => getClassificationDetails(undefined)).toThrow('Invalid classification');
      });

      it('should throw error for empty string classification', () => {
        expect(() => getClassificationDetails('')).toThrow('Invalid classification');
      });
    });
  });

  describe('getRentabilityTresholdMessage', () => {
    const thresholds = { safe: 40, caution: 20 };

    it('should return readable threshold message', () => {
      const result = getRentabilityTresholdMessage('profitable', thresholds);
      expect(result).toContain('Margen >= 40%');
      expect(result).toContain('Margen >= 20%');
      expect(result).toContain('Rentable');
      expect(result).toContain('Margen Reducido');
      expect(result).toContain('No Rentable');
    });

    it('should include both thresholds in message', () => {
      const result = getRentabilityTresholdMessage('profitable', thresholds);
      expect(result).toContain('40');
      expect(result).toContain('20');
    });

    it('should work with custom thresholds', () => {
      const customThresholds = { safe: 50, caution: 25 };
      const result = getRentabilityTresholdMessage('profitable', customThresholds);
      expect(result).toContain('50');
      expect(result).toContain('25');
    });

    it('should work with decimal thresholds', () => {
      const decimalThresholds = { safe: 45.5, caution: 22.5 };
      const result = getRentabilityTresholdMessage('profitable', decimalThresholds);
      expect(result).toContain('45.5');
      expect(result).toContain('22.5');
    });

    describe('error handling', () => {
      it('should throw error if thresholds is null', () => {
        expect(() => getRentabilityTresholdMessage('profitable', null)).toThrow('Invalid thresholds');
      });

      it('should throw error if thresholds is undefined', () => {
        expect(() => getRentabilityTresholdMessage('profitable', undefined)).toThrow(
          'Invalid thresholds'
        );
      });

      it('should throw error if safe is not a number', () => {
        expect(() => getRentabilityTresholdMessage('profitable', { safe: '40', caution: 20 })).toThrow(
          'safe and caution must be numbers'
        );
      });

      it('should throw error if caution is not a number', () => {
        expect(() => getRentabilityTresholdMessage('profitable', { safe: 40, caution: '20' })).toThrow(
          'safe and caution must be numbers'
        );
      });
    });
  });

  describe('validateClassification', () => {
    it('should return true for valid "profitable" classification', () => {
      expect(validateClassification('profitable')).toBe(true);
    });

    it('should return true for valid "profitable_reduced_margin" classification', () => {
      expect(validateClassification('profitable_reduced_margin')).toBe(true);
    });

    it('should return true for valid "unprofitable" classification', () => {
      expect(validateClassification('unprofitable')).toBe(true);
    });

    it('should throw error for invalid classification', () => {
      expect(() => validateClassification('invalid')).toThrow('Invalid classification');
    });

    it('should throw error for null classification', () => {
      expect(() => validateClassification(null)).toThrow('Invalid classification');
    });

    it('should throw error for undefined classification', () => {
      expect(() => validateClassification(undefined)).toThrow('Invalid classification');
    });

    it('should throw error for classification with wrong case', () => {
      expect(() => validateClassification('Profitable')).toThrow('Invalid classification');
    });
  });

  describe('integration: full workflow', () => {
    it('should load thresholds, classify, and get details', () => {
      // Load thresholds from env
      const env = {
        RENTABILITY_THRESHOLD_SAFE: '45',
        RENTABILITY_THRESHOLD_CAUTION: '20',
      };
      const thresholds = loadThresholds(env);

      // Classify a margin
      const classification = classifyRentability(45, thresholds);
      expect(classification).toBe('profitable');

      // Get details for display
      const details = getClassificationDetails(classification);
      expect(details.icon).toBe('✓');
      expect(details.text).toBe('Rentable');

      // Get threshold message
      const message = getRentabilityTresholdMessage(classification, thresholds);
      expect(message).toContain('45');
      expect(message).toContain('20');
    });

    it('should handle reduced margin scenario', () => {
      const thresholds = loadThresholds({});
      const classification = classifyRentability(30, thresholds);
      expect(classification).toBe('profitable_reduced_margin');

      const details = getClassificationDetails(classification);
      expect(details.icon).toBe('⚠');
      expect(details.recommendation).toBe('Precaución');
    });

    it('should handle unprofitable scenario', () => {
      const thresholds = loadThresholds({});
      const classification = classifyRentability(10, thresholds);
      expect(classification).toBe('unprofitable');

      const details = getClassificationDetails(classification);
      expect(details.icon).toBe('✗');
      expect(details.color).toBe('red');
    });
  });
});
