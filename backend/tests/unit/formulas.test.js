/**
 * formulas.test.js
 * 
 * Unit tests for scenario-specific calculation functions in formulas.js
 * 
 * Requirements: RF-05, RF-06, RF-07, RF-08, Req-5, Req-6, Req-7
 */

const Decimal = require('decimal.js');
const {
  applyDiscount,
  simulateDiscountScenario,
  simulate2x1Promotion,
  simulateCombo,
  findTargetPrice,
  calculateBreakEvenPrice
} = require('../../src/lib/formulas');
const { classifyRentability, loadThresholds } = require('../../src/lib/rentabilityClassifier');

// Sample product for testing
const sampleProduct = {
  productId: 'cafe_mediano',
  name: 'Café Mediano',
  price: 2500,
  costInsumos: 800,
  costEmpaque: 150,
  costOperativo: 400,
  commissionPercent: 0,
  commissionFixed: 0,
  currency: 'ARS'
};

const sampleProduct2 = {
  productId: 'medialuna',
  name: 'Medialuna',
  price: 1200,
  costInsumos: 300,
  costEmpaque: 50,
  costOperativo: 150,
  commissionPercent: 0,
  commissionFixed: 0,
  currency: 'ARS'
};

const thresholds = { safe: 40, caution: 20 };

describe('formulas.js - Scenario-Specific Calculations', () => {
  describe('applyDiscount', () => {
    it('should apply 20% discount correctly', () => {
      const result = applyDiscount(2500, 20);
      // 2500 × (1 - 0.20) = 2500 × 0.80 = 2000
      expect(result.toNumber()).toBe(2000);
    });

    it('should handle 0% discount (no change)', () => {
      const result = applyDiscount(2500, 0);
      expect(result.toNumber()).toBe(2500);
    });

    it('should handle 100% discount (free)', () => {
      const result = applyDiscount(2500, 100);
      expect(result.toNumber()).toBe(0);
    });

    it('should throw error for discount > 100%', () => {
      expect(() => applyDiscount(2500, 101)).toThrow('discount must be between 0 and 100%');
    });

    it('should throw error for negative discount', () => {
      expect(() => applyDiscount(2500, -10)).toThrow('discount must be between 0 and 100%');
    });

    it('should use Decimal for precision', () => {
      const result = applyDiscount(1000, 33.33);
      // 1000 × (1 - 0.3333) = 666.7
      const rounded = result.toDecimalPlaces(2).toNumber();
      expect(rounded).toBeCloseTo(666.7, 1);
    });
  });

  describe('simulateDiscountScenario', () => {
    it('should calculate discount scenario correctly', () => {
      const result = simulateDiscountScenario(sampleProduct, 20, thresholds, classifyRentability);

      // Base: price=2500, cost=1350, profit=1150, margin=46%
      expect(result.base.price).toBe(2500);
      expect(result.base.cost).toBeCloseTo(1350, 1);
      expect(result.base.profit).toBeCloseTo(1150, 1);
      expect(result.base.marginPercent).toBeCloseTo(46, 1);

      // Scenario: price=2000, cost=1350, profit=650, margin=32.5%
      expect(result.scenario.price).toBeCloseTo(2000, 0);
      expect(result.scenario.cost).toBeCloseTo(1350, 1);
      expect(result.scenario.profit).toBeCloseTo(650, 0);
      expect(result.scenario.marginPercent).toBeCloseTo(32.5, 1);

      // Delta: profit change=-500, margin change=-13.5pp
      expect(result.delta.profitPerUnit).toBeCloseTo(-500, 0);
      expect(result.delta.marginPoints).toBeCloseTo(-13.5, 1);

      // Classification
      expect(result.classification).toBe('profitable_reduced_margin');
    });

    it('should include Result_Contract fields', () => {
      const result = simulateDiscountScenario(sampleProduct, 10, thresholds, classifyRentability);

      expect(result).toHaveProperty('base');
      expect(result).toHaveProperty('scenario');
      expect(result).toHaveProperty('delta');
      expect(result).toHaveProperty('classification');
      expect(result).toHaveProperty('formulaVersion');
      expect(result).toHaveProperty('timestamp');
      expect(result).toHaveProperty('thresholdsUsed');
    });

    it('should throw error if product is missing', () => {
      expect(() => simulateDiscountScenario(null, 20, thresholds, classifyRentability))
        .toThrow('Product is required');
    });
  });

  describe('simulate2x1Promotion', () => {
    it('should calculate 2x1 promotion correctly', () => {
      const result = simulate2x1Promotion(sampleProduct, thresholds, classifyRentability);

      // Base: price=2500, cost=1350, profit=1150, margin=46%
      expect(result.base.price).toBe(2500);
      expect(result.base.marginPercent).toBeCloseTo(46, 1);

      // Scenario: revenue=2500 (charge for 1), cost=2700 (deliver 2), profit=-100 per unit
      // Margin = -200 / 2500 × 100 = -8%
      expect(result.scenario.price).toBeCloseTo(2500, 0);
      expect(result.scenario.cost).toBeCloseTo(2700, 0);
      expect(result.scenario.marginPercent).toBeCloseTo(-8, 1);

      // Per unit profit = -200 / 2 = -100
      expect(result.scenario.profit).toBeCloseTo(-100, 0);

      // Delta: profit change = -100 - 1150 = -1250, margin change ≈ -54pp
      expect(result.delta.profitPerUnit).toBeCloseTo(-1250, 0);
      expect(result.delta.marginPoints).toBeCloseTo(-54, 1);

      // Classification: unprofitable
      expect(result.classification).toBe('unprofitable');
    });

    it('should include additionalContext with transaction metrics', () => {
      const result = simulate2x1Promotion(sampleProduct, thresholds, classifyRentability);

      expect(result).toHaveProperty('additionalContext');
      expect(result.additionalContext.promotionType).toBe('2x1');
      expect(result.additionalContext).toHaveProperty('transactionMetrics');
      expect(result.additionalContext.transactionMetrics.unitsDelivered).toBe(2);
      expect(result.additionalContext.transactionMetrics.unitsCharged).toBe(1);
    });

    it('should throw error for free or negative price', () => {
      const freeProduct = { ...sampleProduct, price: 0 };
      expect(() => simulate2x1Promotion(freeProduct, thresholds, classifyRentability))
        .toThrow('cannot simulate 2x1 for free or negative price');
    });
  });

  describe('simulateCombo', () => {
    it('should calculate combo correctly', () => {
      const result = simulateCombo(
        [sampleProduct, sampleProduct2],
        [1, 1],
        0,
        thresholds,
        classifyRentability
      );

      // Base revenue = 2500 + 1200 = 3700
      // Base cost ≈ 1350 + 500 = 1850
      // Base profit ≈ 1850
      // Base margin ≈ 50%
      expect(result.base.price).toBeCloseTo(3700, 0);
      expect(result.base.marginPercent).toBeCloseTo(50, 1);

      // Scenario (no discount): same as base
      expect(result.scenario.price).toBeCloseTo(3700, 0);

      // Delta should be small (essentially 0)
      expect(result.delta.profitPerUnit).toBeCloseTo(0, 1);
    });

    it('should apply combo discount', () => {
      const result = simulateCombo(
        [sampleProduct, sampleProduct2],
        [1, 1],
        20,
        thresholds,
        classifyRentability
      );

      // With 20% discount: 3700 × 0.8 = 2960
      expect(result.scenario.price).toBeCloseTo(2960, 0);
    });

    it('should include itemized breakdown', () => {
      const result = simulateCombo(
        [sampleProduct, sampleProduct2],
        [1, 1],
        0,
        thresholds,
        classifyRentability
      );

      expect(result.additionalContext).toHaveProperty('itemized');
      expect(result.additionalContext.itemized).toHaveLength(2);
      expect(result.additionalContext.itemized[0].productId).toBe('cafe_mediano');
      expect(result.additionalContext.itemized[1].productId).toBe('medialuna');
    });

    it('should throw error for mismatched arrays', () => {
      expect(() => simulateCombo(
        [sampleProduct, sampleProduct2],
        [1],
        0,
        thresholds,
        classifyRentability
      )).toThrow('arrays must have the same length');
    });

    it('should throw error for invalid discount', () => {
      expect(() => simulateCombo(
        [sampleProduct],
        [1],
        150,
        thresholds,
        classifyRentability
      )).toThrow('combo discount must be between 0 and 100%');
    });
  });

  describe('findTargetPrice', () => {
    it('should calculate required price for 40% margin', () => {
      const result = findTargetPrice(sampleProduct, 40, thresholds, classifyRentability);

      // cost = 1350, target margin = 40%
      // price = 1350 / (1 - 0.40) = 1350 / 0.60 = 2250
      expect(result.scenario.price).toBeCloseTo(2250, 0);
      expect(result.scenario.marginPercent).toBeCloseTo(40, 1);

      // Classification at exactly 40% should be "profitable"
      expect(result.classification).toBe('profitable');
    });

    it('should calculate required price for 20% margin', () => {
      const result = findTargetPrice(sampleProduct, 20, thresholds, classifyRentability);

      // price = 1350 / (1 - 0.20) = 1350 / 0.80 = 1687.5
      expect(result.scenario.price).toBeCloseTo(1687.5, 1);
      expect(result.scenario.marginPercent).toBeCloseTo(20, 1);

      // Classification at exactly 20% should be "profitable_reduced_margin"
      expect(result.classification).toBe('profitable_reduced_margin');
    });

    it('should include price increase delta', () => {
      const result = findTargetPrice(sampleProduct, 50, thresholds, classifyRentability);

      // Current price = 2500, required ≈ 2700
      // Current margin ≈ 46%, target = 50%
      expect(result.additionalContext.priceIncrease).toBeGreaterThan(0);
    });

    it('should throw error for 100% margin', () => {
      expect(() => findTargetPrice(sampleProduct, 100, thresholds, classifyRentability))
        .toThrow('cannot calculate price for 100% margin');
    });

    it('should throw error for negative margin', () => {
      expect(() => findTargetPrice(sampleProduct, -10, thresholds, classifyRentability))
        .toThrow('target margin must be non-negative');
    });
  });

  describe('calculateBreakEvenPrice', () => {
    it('should calculate break-even for 2x1 promotion', () => {
      const result = calculateBreakEvenPrice(sampleProduct, 0, 2, 1);

      // For 0% margin: price = cost × 2 / (1 - 0) / 1 = 1350 × 2 = 2700
      expect(result.pricePerCharge).toBeCloseTo(2700, 0);
      expect(result.margin).toBeCloseTo(0, 1);
    });

    it('should calculate break-even for combo', () => {
      const result = calculateBreakEvenPrice(sampleProduct, 0, 1, 1);

      // For 1 unit delivered, 1 unit charged at 0% margin: price = cost = 1350
      expect(result.pricePerCharge).toBeCloseTo(1350, 0);
      expect(result.margin).toBeCloseTo(0, 1);
    });

    it('should calculate profit per unit correctly', () => {
      const result = calculateBreakEvenPrice(sampleProduct, 10, 2, 1);

      // With 2 units delivered and 10% margin target
      expect(result).toHaveProperty('profitPerUnit');
      expect(result.profitPerUnit).toBeLessThan(result.profitPerCharge);
    });

    it('should throw error for 100% margin', () => {
      expect(() => calculateBreakEvenPrice(sampleProduct, 100, 2, 1))
        .toThrow('cannot calculate break-even for 100% margin');
    });

    it('should throw error for invalid quantities', () => {
      expect(() => calculateBreakEvenPrice(sampleProduct, 10, 0, 1))
        .toThrow('unitsDelivered must be a positive integer');

      expect(() => calculateBreakEvenPrice(sampleProduct, 10, 2, 0))
        .toThrow('unitsCharged must be a positive integer');
    });
  });

  describe('Integration Tests', () => {
    it('should handle complex scenario chain', () => {
      // Start with discount scenario
      const discountResult = simulateDiscountScenario(sampleProduct, 20, thresholds, classifyRentability);
      expect(discountResult.classification).toBe('profitable_reduced_margin');

      // Calculate required price to reach target margin
      const targetResult = findTargetPrice(sampleProduct, 30, thresholds, classifyRentability);
      expect(targetResult.scenario.marginPercent).toBeCloseTo(30, 1);

      // Verify 2x1 is worse than original
      const promoResult = simulate2x1Promotion(sampleProduct, thresholds, classifyRentability);
      expect(promoResult.classification).toBe('unprofitable');
    });

    it('should maintain precision through multiple operations', () => {
      const discounted = applyDiscount(1000, 33.33);
      const price = discounted.toNumber();

      const result = simulateDiscountScenario(
        { ...sampleProduct, price },
        0,
        thresholds,
        classifyRentability
      );

      // Precision should be maintained
      expect(result.base.price).toBeCloseTo(price, 2);
    });
  });
});
