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

    it('should handle 50% discount — halves the price', () => {
      const result = applyDiscount(2500, 50);
      // 2500 × (1 - 0.50) = 2500 × 0.50 = 1250
      expect(result.toNumber()).toBe(1250);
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

    it('Result_Contract from a discount simulation matches the required schema', () => {
      // applyDiscount() feeds into simulateDiscountScenario(), which returns the Result_Contract.
      // This test validates that the full contract structure is correct (RF-05, Req-5 AC-3).
      const result = simulateDiscountScenario(sampleProduct, 20, thresholds, classifyRentability);

      // Top-level required fields
      expect(result).toHaveProperty('base');
      expect(result).toHaveProperty('scenario');
      expect(result).toHaveProperty('classification');
      expect(result).toHaveProperty('delta');
      expect(result).toHaveProperty('formulaVersion');

      // base sub-fields
      expect(result.base).toHaveProperty('price');
      expect(result.base).toHaveProperty('cost');
      expect(result.base).toHaveProperty('profit');
      expect(result.base).toHaveProperty('marginPercent');

      // scenario sub-fields
      expect(result.scenario).toHaveProperty('price');
      expect(result.scenario).toHaveProperty('cost');
      expect(result.scenario).toHaveProperty('profit');
      expect(result.scenario).toHaveProperty('marginPercent');

      // delta sub-fields
      expect(result.delta).toHaveProperty('profitPerUnit');
      expect(result.delta).toHaveProperty('marginPoints');

      // classification is one of the three allowed values
      expect(['profitable', 'profitable_reduced_margin', 'unprofitable'])
        .toContain(result.classification);

      // formulaVersion is a non-empty string
      expect(typeof result.formulaVersion).toBe('string');
      expect(result.formulaVersion.length).toBeGreaterThan(0);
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

  /**
   * Task 17.2 — dedicated tests for simulate2x1Promotion()
   *
   * Validates: Requirements RF-06, Req-6
   */
  describe('simulate2x1Promotion – task 17.2 coverage', () => {
    it('revenue equals single-unit price, cost equals double unit cost', () => {
      // For cafe_mediano: price=2500, costBase=1350
      // Expected operation revenue = 2500, operation cost = 1350×2 = 2700
      const result = simulate2x1Promotion(sampleProduct, thresholds, classifyRentability);

      expect(result.additionalContext.transactionMetrics.operationRevenue)
        .toBeCloseTo(2500, 2);
      expect(result.additionalContext.transactionMetrics.operationCost)
        .toBeCloseTo(2700, 2);
      // Confirm units counters match the 2x1 contract
      expect(result.additionalContext.transactionMetrics.unitsCharged).toBe(1);
      expect(result.additionalContext.transactionMetrics.unitsDelivered).toBe(2);
    });

    it('margin equals (revenue − 2×cost) / revenue × 100', () => {
      // For cafe_mediano: revenue=2500, cost per unit=1350
      // margin = (2500 − 2700) / 2500 × 100 = −200/2500 × 100 = −8%
      const result = simulate2x1Promotion(sampleProduct, thresholds, classifyRentability);

      const { operationRevenue, operationCost } =
        result.additionalContext.transactionMetrics;

      const expectedMargin = ((operationRevenue - operationCost) / operationRevenue) * 100;

      expect(result.scenario.marginPercent).toBeCloseTo(expectedMargin, 4);
      // Sanity-check the specific value
      expect(result.scenario.marginPercent).toBeCloseTo(-8, 1);
    });

    it('Result_Contract contains a classification field with a valid enum value', () => {
      const validClassifications = ['profitable', 'profitable_reduced_margin', 'unprofitable'];

      const result = simulate2x1Promotion(sampleProduct, thresholds, classifyRentability);

      expect(result).toHaveProperty('classification');
      expect(validClassifications).toContain(result.classification);
    });

    it('negative-profit edge case: cost per unit greater than price / 2', () => {
      // A product whose costBase (900) > price/2 (500/2 = 250) → negative profit
      const expensiveProduct = {
        productId: 'expensive',
        name: 'Expensive Item',
        price: 500,
        costInsumos: 600,
        costEmpaque: 100,
        costOperativo: 200,
        commissionPercent: 0,
        commissionFixed: 0,
        currency: 'ARS'
      };

      // costBase = 900, operationCost = 1800, operationRevenue = 500
      // profit per operation = 500 - 1800 = -1300 → definitely unprofitable
      const result = simulate2x1Promotion(expensiveProduct, thresholds, classifyRentability);

      expect(result.scenario.profit).toBeLessThan(0);
      expect(result.classification).toBe('unprofitable');
    });

    it('zero-cost edge case: 2x1 on a free-to-produce product yields 100% margin', () => {
      // If costBase = 0 the business never loses money, even giving away two units
      const zeroCostProduct = {
        productId: 'zero_cost',
        name: 'Zero Cost Item',
        price: 1000,
        costInsumos: 0,
        costEmpaque: 0,
        costOperativo: 0,
        commissionPercent: 0,
        commissionFixed: 0,
        currency: 'ARS'
      };

      // operationRevenue = 1000, operationCost = 0×2 = 0
      // margin = (1000 - 0) / 1000 × 100 = 100%  (clamped to 1000 by engine for >1000, here it's exactly 100)
      const result = simulate2x1Promotion(zeroCostProduct, thresholds, classifyRentability);

      expect(result.scenario.profit).toBeCloseTo(500, 2); // per-unit profit = 1000/2
      expect(result.scenario.marginPercent).toBeCloseTo(100, 1);
      expect(result.classification).toBe('profitable');
    });
  });

  /**
   * Task 17.3 — dedicated tests for simulateCombo() and findTargetPrice()
   *
   * Validates: Requirements RF-07, Req-7
   */
  describe('simulateCombo – task 17.3 coverage', () => {
    it('combo cost equals sum of (product_cost × quantity) for each item', () => {
      // cafe_mediano: costTotal = 1350, qty=2 → 2700
      // medialuna:    costTotal = 500,  qty=3 → 1500
      // Expected combo_cost = 2700 + 1500 = 4200
      const result = simulateCombo(
        [sampleProduct, sampleProduct2],
        [2, 3],
        0,
        thresholds,
        classifyRentability
      );

      expect(result.scenario.cost).toBeCloseTo(4200, 1);
    });

    it('combo revenue equals sum of (product_price × quantity) when discount is 0', () => {
      // cafe_mediano: 2500×2 = 5000
      // medialuna:    1200×3 = 3600
      // combo_revenue = 5000 + 3600 = 8600 (no discount)
      const result = simulateCombo(
        [sampleProduct, sampleProduct2],
        [2, 3],
        0,
        thresholds,
        classifyRentability
      );

      expect(result.scenario.price).toBeCloseTo(8600, 0);
    });

    it('combo revenue applies discount to the aggregated total', () => {
      // Base revenue = 5000 + 3600 = 8600
      // With 25% discount: 8600 × 0.75 = 6450
      const result = simulateCombo(
        [sampleProduct, sampleProduct2],
        [2, 3],
        25,
        thresholds,
        classifyRentability
      );

      expect(result.scenario.price).toBeCloseTo(6450, 0);
    });

    it('combo profit equals combo_revenue − combo_cost', () => {
      // combo_revenue = 8600, combo_cost = 4200
      // combo_profit = 8600 − 4200 = 4400
      const result = simulateCombo(
        [sampleProduct, sampleProduct2],
        [2, 3],
        0,
        thresholds,
        classifyRentability
      );

      const expectedProfit = result.scenario.price - result.scenario.cost;
      expect(result.scenario.profit).toBeCloseTo(expectedProfit, 2);
    });

    it('combo margin equals (combo_profit / combo_revenue) × 100', () => {
      const result = simulateCombo(
        [sampleProduct, sampleProduct2],
        [2, 3],
        0,
        thresholds,
        classifyRentability
      );

      const expectedMargin = ((result.scenario.price - result.scenario.cost) / result.scenario.price) * 100;
      // marginPercent is stored rounded to 2 decimal places by createResultContract
      expect(result.scenario.marginPercent).toBeCloseTo(expectedMargin, 2);
    });

    it('itemized breakdown lists each product with correct revenue and cost contribution', () => {
      const result = simulateCombo(
        [sampleProduct, sampleProduct2],
        [2, 3],
        0,
        thresholds,
        classifyRentability
      );

      const { itemized } = result.additionalContext;
      expect(itemized).toHaveLength(2);

      // cafe_mediano qty=2: itemized stores per-unit cost
      const item1 = itemized.find(i => i.productId === 'cafe_mediano');
      expect(item1).toBeDefined();
      expect(item1.quantity).toBe(2);
      expect(item1.revenue).toBeCloseTo(5000, 0);    // 2500 × 2
      expect(item1.cost).toBeCloseTo(1350, 1);        // per-unit cost stored in itemized

      // medialuna qty=3
      const item2 = itemized.find(i => i.productId === 'medialuna');
      expect(item2).toBeDefined();
      expect(item2.quantity).toBe(3);
      expect(item2.revenue).toBeCloseTo(3600, 0);     // 1200 × 3
    });

    it('single-product combo with qty=1 matches a plain margin calculation', () => {
      // A single-item combo with no discount should behave identically
      // to a standard margin calculation for that product.
      const result = simulateCombo(
        [sampleProduct],
        [1],
        0,
        thresholds,
        classifyRentability
      );

      // combo_revenue = 2500, combo_cost = 1350, profit = 1150, margin ≈ 46%
      expect(result.scenario.price).toBeCloseTo(2500, 0);
      expect(result.scenario.cost).toBeCloseTo(1350, 1);
      expect(result.scenario.profit).toBeCloseTo(1150, 0);
      expect(result.scenario.marginPercent).toBeCloseTo(46, 1);
    });

    it('throws when quantities array length mismatches products array', () => {
      expect(() => simulateCombo(
        [sampleProduct, sampleProduct2],
        [1],       // only one quantity for two products
        0,
        thresholds,
        classifyRentability
      )).toThrow('arrays must have the same length');
    });

    it('throws for combo discount outside 0–100%', () => {
      expect(() => simulateCombo(
        [sampleProduct],
        [1],
        -5,
        thresholds,
        classifyRentability
      )).toThrow('combo discount must be between 0 and 100%');

      expect(() => simulateCombo(
        [sampleProduct],
        [1],
        110,
        thresholds,
        classifyRentability
      )).toThrow('combo discount must be between 0 and 100%');
    });

    it('combo with 100% discount yields zero revenue and classifies as unprofitable', () => {
      // With 100% discount the revenue = 0, which the engine guards against
      // by clamping margin to -100 and classifying as unprofitable.
      const result = simulateCombo(
        [sampleProduct],
        [1],
        100,
        thresholds,
        classifyRentability
      );

      expect(result.scenario.price).toBeCloseTo(0, 1);
      expect(result.classification).toBe('unprofitable');
    });
  });

  /**
   * Task 17.3 — dedicated tests for findTargetPrice()
   *
   * Validates: Requirements RF-07, RF-08, Req-7, Req-8
   */
  describe('findTargetPrice – task 17.3 coverage', () => {
    it('required_price at exactly 40% margin equals cost / 0.60', () => {
      // cafe_mediano: costTotal = 1350
      // required_price = 1350 / (1 - 0.40) = 1350 / 0.60 = 2250
      const result = findTargetPrice(sampleProduct, 40, thresholds, classifyRentability);

      expect(result.scenario.price).toBeCloseTo(2250, 2);
    });

    it('applying the required_price back into the margin formula yields exactly the target', () => {
      // Round-trip property: calculate price for target → verify margin == target
      const target = 40;
      const result = findTargetPrice(sampleProduct, target, thresholds, classifyRentability);

      // scenario.marginPercent is calculated by the engine from the required price
      expect(result.scenario.marginPercent).toBeCloseTo(target, 4);
    });

    it('target margin 0% yields required_price equal to cost_total (break-even)', () => {
      // margin = 0% → price = cost / (1 - 0) = cost
      // cafe_mediano costTotal = 1350
      const result = findTargetPrice(sampleProduct, 0, thresholds, classifyRentability);

      expect(result.scenario.price).toBeCloseTo(1350, 2);
      expect(result.scenario.marginPercent).toBeCloseTo(0, 2);
    });

    it('target margin 0% is classified as unprofitable (below caution threshold of 20)', () => {
      const result = findTargetPrice(sampleProduct, 0, thresholds, classifyRentability);

      expect(result.classification).toBe('unprofitable');
    });

    it('target margin 100% throws the expected error', () => {
      expect(() => findTargetPrice(sampleProduct, 100, thresholds, classifyRentability))
        .toThrow('cannot calculate price for 100% margin');
    });

    it('target margin above 100 also throws an error', () => {
      expect(() => findTargetPrice(sampleProduct, 101, thresholds, classifyRentability))
        .toThrow();
    });

    it('target margin below 0 throws an error', () => {
      expect(() => findTargetPrice(sampleProduct, -1, thresholds, classifyRentability))
        .toThrow('target margin must be non-negative');
    });

    it('required_price is always greater than cost_total for any positive target margin', () => {
      // For margin > 0: price = cost / (1 - m%) > cost (since divisor < 1)
      [5, 10, 20, 35, 40, 50, 60, 75].forEach(target => {
        const result = findTargetPrice(sampleProduct, target, thresholds, classifyRentability);
        // cost_total = 1350
        expect(result.scenario.price).toBeGreaterThan(1350);
      });
    });

    it('higher target margin requires a higher required_price', () => {
      // Monotonic: more margin → higher price (for the same cost structure)
      const result20 = findTargetPrice(sampleProduct, 20, thresholds, classifyRentability);
      const result40 = findTargetPrice(sampleProduct, 40, thresholds, classifyRentability);
      const result60 = findTargetPrice(sampleProduct, 60, thresholds, classifyRentability);

      expect(result40.scenario.price).toBeGreaterThan(result20.scenario.price);
      expect(result60.scenario.price).toBeGreaterThan(result40.scenario.price);
    });

    it('Result_Contract includes additionalContext with priceIncrease and formulaUsed', () => {
      const result = findTargetPrice(sampleProduct, 40, thresholds, classifyRentability);

      expect(result).toHaveProperty('additionalContext');
      expect(result.additionalContext).toHaveProperty('priceIncrease');
      expect(result.additionalContext).toHaveProperty('formulaUsed');
      expect(result.additionalContext.formulaUsed).toBe('price = cost ÷ (1 - targetMargin%)');
    });

    it('when target is below current margin, priceIncrease is negative (price reduction)', () => {
      // cafe_mediano current margin ≈ 46%. Target = 30% → lower price needed
      const result = findTargetPrice(sampleProduct, 30, thresholds, classifyRentability);

      // required_price = 1350 / 0.70 ≈ 1928.57 < 2500 (current)
      expect(result.additionalContext.priceIncrease).toBeLessThan(0);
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
