const Decimal = require('decimal.js');
const {
  calculateCostBase,
  calculateCommission,
  calculateCostTotal,
  calculateProfit,
  calculateMarginPercent,
  calculateMarginForProduct
} = require('../../src/lib/pricingEngine');

/**
 * Unit Tests for Pricing Engine
 * 
 * Validates: Requirements RF-02, RF-03, RNF-01
 * Tests deterministic calculation, precision, and edge cases
 */

describe('pricingEngine', () => {
  describe('calculateCostBase', () => {
    it('should sum all cost components correctly', () => {
      const product = {
        costInsumos: 800,
        costEmpaque: 150,
        costOperativo: 400
      };

      const result = calculateCostBase(product);

      expect(result).toEqual(new Decimal(1350));
      expect(result instanceof Decimal).toBe(true);
    });

    it('should return zero for product with no costs', () => {
      const product = {
        costInsumos: 0,
        costEmpaque: 0,
        costOperativo: 0
      };

      const result = calculateCostBase(product);

      expect(result).toEqual(new Decimal(0));
    });

    it('should handle missing cost fields as zero', () => {
      const product = {};

      const result = calculateCostBase(product);

      expect(result).toEqual(new Decimal(0));
    });

    it('should handle partial cost fields', () => {
      const product = {
        costInsumos: 500,
        costEmpaque: 100
      };

      const result = calculateCostBase(product);

      expect(result).toEqual(new Decimal(600));
    });

    it('should throw error for null product', () => {
      expect(() => {
        calculateCostBase(null);
      }).toThrow('Product is required');
    });

    it('should preserve precision with large numbers', () => {
      const product = {
        costInsumos: 123456789,
        costEmpaque: 987654321,
        costOperativo: 111111111
      };

      const result = calculateCostBase(product);

      expect(result).toEqual(new Decimal('1222222221'));
    });

    it('should be deterministic - same input produces same output', () => {
      const product = {
        costInsumos: 800,
        costEmpaque: 150,
        costOperativo: 400
      };

      const result1 = calculateCostBase(product);
      const result2 = calculateCostBase(product);

      expect(result1.toString()).toBe(result2.toString());
    });
  });

  describe('calculateCommission', () => {
    it('should calculate percentage-based commission only', () => {
      const price = 2500;
      const commissionPercent = 10;
      const commissionFixed = 0;

      const result = calculateCommission(price, commissionPercent, commissionFixed);

      expect(result).toEqual(new Decimal(250));
    });

    it('should calculate fixed commission only', () => {
      const price = 2500;
      const commissionPercent = 0;
      const commissionFixed = 50;

      const result = calculateCommission(price, commissionPercent, commissionFixed);

      expect(result).toEqual(new Decimal(50));
    });

    it('should calculate combined percentage and fixed commission', () => {
      const price = 2500;
      const commissionPercent = 10;
      const commissionFixed = 50;

      const result = calculateCommission(price, commissionPercent, commissionFixed);

      expect(result).toEqual(new Decimal(300));
    });

    it('should handle zero commission', () => {
      const price = 2500;
      const commissionPercent = 0;
      const commissionFixed = 0;

      const result = calculateCommission(price, commissionPercent, commissionFixed);

      expect(result).toEqual(new Decimal(0));
    });

    it('should handle 100% commission percentage', () => {
      const price = 1000;
      const commissionPercent = 100;
      const commissionFixed = 0;

      const result = calculateCommission(price, commissionPercent, commissionFixed);

      expect(result).toEqual(new Decimal(1000));
    });

    it('should handle fractional percentages', () => {
      const price = 1000;
      const commissionPercent = 2.5;
      const commissionFixed = 0;

      const result = calculateCommission(price, commissionPercent, commissionFixed);

      expect(result).toEqual(new Decimal(25));
    });

    it('should throw error for negative price', () => {
      expect(() => {
        calculateCommission(-100, 10, 0);
      }).toThrow('Price cannot be negative');
    });

    it('should handle undefined commission values as zero', () => {
      const result = calculateCommission(1000, undefined, undefined);

      expect(result).toEqual(new Decimal(0));
    });

    it('should preserve precision with decimal values', () => {
      const price = 1000.50;
      const commissionPercent = 3.75;
      const commissionFixed = 25.25;

      const result = calculateCommission(price, commissionPercent, commissionFixed);

      // Expected: (1000.50 * 3.75 / 100) + 25.25 = 37.51875 + 25.25 = 62.76875
      expect(result).toEqual(new Decimal('62.76875'));
    });
  });

  describe('calculateCostTotal', () => {
    it('should add costBase and commission', () => {
      const costBase = new Decimal(1350);
      const commission = new Decimal(250);

      const result = calculateCostTotal(costBase, commission);

      expect(result).toEqual(new Decimal(1600));
    });

    it('should handle zero values', () => {
      const costBase = new Decimal(0);
      const commission = new Decimal(0);

      const result = calculateCostTotal(costBase, commission);

      expect(result).toEqual(new Decimal(0));
    });

    it('should throw error if costBase is not Decimal', () => {
      expect(() => {
        calculateCostTotal(1350, new Decimal(250));
      }).toThrow('costBase and commission must be Decimal instances');
    });

    it('should throw error if commission is not Decimal', () => {
      expect(() => {
        calculateCostTotal(new Decimal(1350), 250);
      }).toThrow('costBase and commission must be Decimal instances');
    });

    it('should preserve precision', () => {
      const costBase = new Decimal('1350.75');
      const commission = new Decimal('250.25');

      const result = calculateCostTotal(costBase, commission);

      expect(result).toEqual(new Decimal('1601'));
    });
  });

  describe('calculateProfit', () => {
    it('should calculate positive profit', () => {
      const price = 2500;
      const costTotal = new Decimal(1350);

      const result = calculateProfit(price, costTotal);

      expect(result).toEqual(new Decimal(1150));
    });

    it('should calculate negative profit when cost exceeds price', () => {
      const price = 1000;
      const costTotal = new Decimal(1200);

      const result = calculateProfit(price, costTotal);

      expect(result).toEqual(new Decimal(-200));
    });

    it('should calculate zero profit', () => {
      const price = 1000;
      const costTotal = new Decimal(1000);

      const result = calculateProfit(price, costTotal);

      expect(result).toEqual(new Decimal(0));
    });

    it('should throw error if costTotal is not Decimal', () => {
      expect(() => {
        calculateProfit(2500, 1350);
      }).toThrow('costTotal must be a Decimal instance');
    });

    it('should preserve precision with decimal values', () => {
      const price = 2500.75;
      const costTotal = new Decimal('1350.25');

      const result = calculateProfit(price, costTotal);

      expect(result).toEqual(new Decimal('1150.50'));
    });
  });

  describe('calculateMarginPercent', () => {
    it('should calculate margin percentage correctly', () => {
      const profit = new Decimal(1150);
      const price = new Decimal(2500);

      const result = calculateMarginPercent(profit, price);

      // Expected: (1150 / 2500) * 100 = 46
      expect(result).toEqual(new Decimal(46));
    });

    it('should calculate negative margin for losses', () => {
      const profit = new Decimal(-200);
      const price = new Decimal(1000);

      const result = calculateMarginPercent(profit, price);

      // Expected: (-200 / 1000) * 100 = -20
      expect(result).toEqual(new Decimal(-20));
    });

    it('should calculate zero margin for breakeven', () => {
      const profit = new Decimal(0);
      const price = new Decimal(1000);

      const result = calculateMarginPercent(profit, price);

      expect(result).toEqual(new Decimal(0));
    });

    it('should throw error for zero price', () => {
      expect(() => {
        calculateMarginPercent(new Decimal(100), new Decimal(0));
      }).toThrow('Cannot calculate margin for price ≤ 0');
    });

    it('should throw error for negative price', () => {
      expect(() => {
        calculateMarginPercent(new Decimal(100), new Decimal(-500));
      }).toThrow('Cannot calculate margin for price ≤ 0');
    });

    it('should throw error if profit is not Decimal', () => {
      expect(() => {
        calculateMarginPercent(100, new Decimal(1000));
      }).toThrow('profit and price must be Decimal instances');
    });

    it('should throw error if price is not Decimal', () => {
      expect(() => {
        calculateMarginPercent(new Decimal(100), 1000);
      }).toThrow('profit and price must be Decimal instances');
    });

    it('should clamp unrealistic values below -100', () => {
      const profit = new Decimal(-2500);
      const price = new Decimal(100);

      const result = calculateMarginPercent(profit, price);

      // (-2500 / 100) * 100 = -2500, clamped to -100
      expect(result).toEqual(new Decimal(-100));
    });

    it('should clamp unrealistic values above 1000', () => {
      const profit = new Decimal(50000);
      const price = new Decimal(10);

      const result = calculateMarginPercent(profit, price);

      // (50000 / 10) * 100 = 500000, clamped to 1000
      expect(result).toEqual(new Decimal(1000));
    });

    it('should preserve precision with fractional values', () => {
      const profit = new Decimal('46.5');
      const price = new Decimal('100');

      const result = calculateMarginPercent(profit, price);

      // (46.5 / 100) * 100 = 46.5
      expect(result).toEqual(new Decimal('46.5'));
    });

    it('should calculate high margin percentage correctly', () => {
      const profit = new Decimal(900);
      const price = new Decimal(1000);

      const result = calculateMarginPercent(profit, price);

      // (900 / 1000) * 100 = 90
      expect(result).toEqual(new Decimal(90));
    });
  });

  describe('calculateMarginForProduct', () => {
    it('should calculate all metrics for valid product', () => {
      const product = {
        productId: 'cafe_mediano',
        name: 'Café Mediano',
        price: 2500,
        costInsumos: 800,
        costEmpaque: 150,
        costOperativo: 400,
        commissionPercent: 0,
        commissionFixed: 0
      };

      const result = calculateMarginForProduct(product);

      expect(result).toHaveProperty('costBase');
      expect(result).toHaveProperty('commission');
      expect(result).toHaveProperty('costTotal');
      expect(result).toHaveProperty('profit');
      expect(result).toHaveProperty('marginPercent');

      expect(result.costBase).toEqual(new Decimal(1350));
      expect(result.commission).toEqual(new Decimal(0));
      expect(result.costTotal).toEqual(new Decimal(1350));
      expect(result.profit).toEqual(new Decimal(1150));
      expect(result.marginPercent).toEqual(new Decimal(46));
    });

    it('should include commission in calculations', () => {
      const product = {
        productId: 'cafe_mediano',
        name: 'Café Mediano',
        price: 2500,
        costInsumos: 800,
        costEmpaque: 150,
        costOperativo: 400,
        commissionPercent: 2,
        commissionFixed: 0
      };

      const result = calculateMarginForProduct(product);

      // Commission = 2500 * 2 / 100 = 50
      expect(result.commission).toEqual(new Decimal(50));
      expect(result.costTotal).toEqual(new Decimal(1400));
      expect(result.profit).toEqual(new Decimal(1100));
    });

    it('should calculate accurate margin with commission', () => {
      const product = {
        productId: 'cafe_mediano',
        name: 'Café Mediano',
        price: 2500,
        costInsumos: 800,
        costEmpaque: 150,
        costOperativo: 400,
        commissionPercent: 2,
        commissionFixed: 0
      };

      const result = calculateMarginForProduct(product);

      // profit = 1100, price = 2500
      // margin = (1100 / 2500) * 100 = 44
      expect(result.marginPercent).toEqual(new Decimal(44));
    });

    it('should throw error for null product', () => {
      expect(() => {
        calculateMarginForProduct(null);
      }).toThrow('Product is required');
    });

    it('should throw error for zero price', () => {
      const product = {
        price: 0,
        costInsumos: 100,
        costEmpaque: 50,
        costOperativo: 50
      };

      expect(() => {
        calculateMarginForProduct(product);
      }).toThrow('Cannot calculate margin for price ≤ 0');
    });

    it('should throw error for negative price', () => {
      const product = {
        price: -100,
        costInsumos: 100,
        costEmpaque: 50,
        costOperativo: 50
      };

      expect(() => {
        calculateMarginForProduct(product);
      }).toThrow('Cannot calculate margin for price ≤ 0');
    });

    it('should be deterministic - same product produces same result', () => {
      const product = {
        productId: 'cafe_mediano',
        name: 'Café Mediano',
        price: 2500,
        costInsumos: 800,
        costEmpaque: 150,
        costOperativo: 400,
        commissionPercent: 2.5,
        commissionFixed: 10
      };

      const result1 = calculateMarginForProduct(product);
      const result2 = calculateMarginForProduct(product);

      expect(result1.costBase.toString()).toBe(result2.costBase.toString());
      expect(result1.commission.toString()).toBe(result2.commission.toString());
      expect(result1.costTotal.toString()).toBe(result2.costTotal.toString());
      expect(result1.profit.toString()).toBe(result2.profit.toString());
      expect(result1.marginPercent.toString()).toBe(result2.marginPercent.toString());
    });

    it('should handle product with high costs (unprofitable scenario)', () => {
      const product = {
        productId: 'expensive_item',
        name: 'Expensive Item',
        price: 1000,
        costInsumos: 600,
        costEmpaque: 200,
        costOperativo: 300,
        commissionPercent: 0,
        commissionFixed: 0
      };

      const result = calculateMarginForProduct(product);

      // costTotal = 1100, price = 1000, profit = -100
      expect(result.costTotal).toEqual(new Decimal(1100));
      expect(result.profit).toEqual(new Decimal(-100));
      // margin = (-100 / 1000) * 100 = -10
      expect(result.marginPercent).toEqual(new Decimal(-10));
    });

    it('should handle realistic coffee shop product', () => {
      const product = {
        productId: 'medialuna',
        name: 'Medialuna',
        price: 1500,
        costInsumos: 400,
        costEmpaque: 50,
        costOperativo: 150,
        commissionPercent: 1.5,
        commissionFixed: 0
      };

      const result = calculateMarginForProduct(product);

      const expectedCostBase = new Decimal(600);
      const expectedCommission = new Decimal('22.5'); // 1500 * 1.5 / 100
      const expectedCostTotal = new Decimal('622.5');
      const expectedProfit = new Decimal('877.5');
      const expectedMargin = new Decimal('58.5'); // (877.5 / 1500) * 100

      expect(result.costBase).toEqual(expectedCostBase);
      expect(result.commission).toEqual(expectedCommission);
      expect(result.costTotal).toEqual(expectedCostTotal);
      expect(result.profit).toEqual(expectedProfit);
      expect(result.marginPercent).toEqual(expectedMargin);
    });

    it('should handle product with both percentage and fixed commission', () => {
      const product = {
        productId: 'cortado',
        name: 'Cortado',
        price: 2000,
        costInsumos: 500,
        costEmpaque: 100,
        costOperativo: 200,
        commissionPercent: 2,
        commissionFixed: 20
      };

      const result = calculateMarginForProduct(product);

      // costBase = 800
      // commission = (2000 * 2 / 100) + 20 = 40 + 20 = 60
      // costTotal = 860
      // profit = 2000 - 860 = 1140
      // margin = (1140 / 2000) * 100 = 57
      expect(result.costBase).toEqual(new Decimal(800));
      expect(result.commission).toEqual(new Decimal(60));
      expect(result.costTotal).toEqual(new Decimal(860));
      expect(result.profit).toEqual(new Decimal(1140));
      expect(result.marginPercent).toEqual(new Decimal(57));
    });
  });

  describe('Determinism verification', () => {
    it('should produce identical results for identical inputs across multiple calls', () => {
      const product = {
        productId: 'test_product',
        name: 'Test Product',
        price: 2500,
        costInsumos: 800,
        costEmpaque: 150,
        costOperativo: 400,
        commissionPercent: 2.5,
        commissionFixed: 15
      };

      const results = [];
      for (let i = 0; i < 5; i++) {
        results.push(calculateMarginForProduct(product));
      }

      // All results should be identical
      for (let i = 1; i < results.length; i++) {
        expect(results[i].costBase.toString()).toBe(results[0].costBase.toString());
        expect(results[i].commission.toString()).toBe(results[0].commission.toString());
        expect(results[i].costTotal.toString()).toBe(results[0].costTotal.toString());
        expect(results[i].profit.toString()).toBe(results[0].profit.toString());
        expect(results[i].marginPercent.toString()).toBe(results[0].marginPercent.toString());
      }
    });

    it('should not accumulate rounding errors with decimal.js', () => {
      // This test verifies that we're using Decimal.js correctly
      // and not introducing floating-point rounding errors
      const price = 100;
      const costInsumos = 33.33;
      const costEmpaque = 33.33;
      const costOperativo = 33.34;
      const commissionPercent = 7.5;
      const commissionFixed = 2.5;

      const product = {
        productId: 'precision_test',
        name: 'Precision Test',
        price: price,
        costInsumos: costInsumos,
        costEmpaque: costEmpaque,
        costOperativo: costOperativo,
        commissionPercent: commissionPercent,
        commissionFixed: commissionFixed
      };

      const result = calculateMarginForProduct(product);

      // With floating point, the costs wouldn't sum to exactly 100
      // With Decimal.js, we maintain precision
      expect(result.costBase.toString()).toBe('100');
      
      // Commission calculation should be exact: (100 * 7.5 / 100) + 2.5 = 10
      expect(result.commission.toString()).toBe('10');
      
      // costTotal should be exactly 110
      expect(result.costTotal.toString()).toBe('110');
      
      // profit should be exactly -10 (100 - 110)
      expect(result.profit.toString()).toBe('-10');
      
      // margin should be exact: (-10 / 100) * 100 = -10
      expect(result.marginPercent.toString()).toBe('-10');
    });
  });

  describe('Edge cases and boundary conditions', () => {
    it('should handle very large price values', () => {
      const product = {
        productId: 'luxury_item',
        name: 'Luxury Item',
        price: 999999999,
        costInsumos: 100000000,
        costEmpaque: 50000000,
        costOperativo: 25000000,
        commissionPercent: 1,
        commissionFixed: 0
      };

      const result = calculateMarginForProduct(product);

      expect(result.profit.isPositive()).toBe(true);
      expect(result.marginPercent.isPositive()).toBe(true);
    });

    it('should handle very small price values', () => {
      const product = {
        productId: 'tiny_item',
        name: 'Tiny Item',
        price: 10,
        costInsumos: 3,
        costEmpaque: 2,
        costOperativo: 1,
        commissionPercent: 0,
        commissionFixed: 0
      };

      const result = calculateMarginForProduct(product);

      expect(result.profit).toEqual(new Decimal(4));
      expect(result.marginPercent).toEqual(new Decimal(40));
    });

    it('should handle fractional monetary amounts', () => {
      const product = {
        productId: 'fractional',
        name: 'Fractional Price',
        price: 99.99,
        costInsumos: 33.33,
        costEmpaque: 10.5,
        costOperativo: 5.25,
        commissionPercent: 2.5,
        commissionFixed: 1.11
      };

      const result = calculateMarginForProduct(product);

      expect(result.costBase).toEqual(new Decimal('49.08'));
      // Commission: (99.99 * 2.5 / 100) + 1.11 = 2.49975 + 1.11 = 3.60975
      expect(result.commission.toString()).toMatch(/^3\.6097/);
    });
  });
});
