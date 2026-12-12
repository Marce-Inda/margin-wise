/**
 * formulas.js
 * 
 * Scenario-specific calculation functions for MarginWise.
 * 
 * This module contains functions for simulating various pricing and promotion scenarios:
 * - Percentage discounts
 * - 2x1 promotions (buy two, pay for one)
 * - Combo offers (bundled products)
 * - Target margin calculations (required price finder)
 * - Break-even analysis
 * 
 * All calculations use Decimal.js for fixed-point precision to ensure
 * deterministic, repeatable results.
 * 
 * Requirements: RF-05, RF-06, RF-07, RF-08, Req-5, Req-6, Req-7
 */

const Decimal = require('decimal.js');
const { calculateMarginForProduct, calculateProfit, calculateMarginPercent } = require('./pricingEngine');
const { createResultContract } = require('./formatters');

/**
 * Apply a percentage discount to a base price
 * 
 * Formula: discountedPrice = basePrice × (1 - discountPercent ÷ 100)
 * 
 * @param {number|Decimal} basePrice - Original price
 * @param {number} discountPercent - Discount percentage (0-100)
 * @returns {Decimal} Discounted price in full precision
 * @throws {Error} If discount is outside 0-100 range
 * 
 * Requirements: RF-05, Req-5 AC-1
 * 
 * Example:
 * applyDiscount(2500, 20) -> Decimal("2000")  // 20% off
 * applyDiscount(2500, 0)  -> Decimal("2500")  // no discount
 */
function applyDiscount(basePrice, discountPercent) {
  if (discountPercent < 0 || discountPercent > 100) {
    throw new Error('discount must be between 0 and 100%');
  }

  const basePriceDecimal = new Decimal(basePrice);
  const discountDecimal = new Decimal(discountPercent);

  // discountedPrice = basePrice × (1 - discountPercent ÷ 100)
  const discountFactor = new Decimal(1).minus(discountDecimal.dividedBy(100));
  return basePriceDecimal.times(discountFactor);
}

/**
 * Simulate a discount scenario and return complete Result_Contract
 * 
 * @param {Object} product - Product object with pricing and cost information
 * @param {number} discountPercent - Discount percentage (0-100)
 * @param {Object} thresholds - Rentability thresholds { safe, caution }
 * @param {Function} classifyRentability - Classification function
 * @returns {Object} Result_Contract with base, scenario, delta, classification
 * @throws {Error} If inputs are invalid
 * 
 * Requirements: RF-05, Req-5
 * 
 * Example output:
 * {
 *   base: { price: 2500, cost: 1350, profit: 1150, marginPercent: 46.0, currency: "ARS" },
 *   scenario: { price: 2000, cost: 1350, profit: 650, marginPercent: 32.5 },
 *   delta: { profitPerUnit: -500, marginPoints: -13.5 },
 *   classification: "profitable_reduced_margin",
 *   thresholdsUsed: { safe: 40, caution: 20 },
 *   formulaVersion: "1.0",
 *   timestamp: "2024-01-15T10:30:00.000Z"
 * }
 */
function simulateDiscountScenario(product, discountPercent, thresholds, classifyRentability) {
  if (!product) {
    throw new Error('Product is required');
  }

  // Calculate base scenario (current product state)
  const baseMetrics = calculateMarginForProduct(product);

  // Apply discount to get scenario price
  const scenarioPrice = applyDiscount(product.price, discountPercent);

  // Cost and commission remain the same (cost base doesn't change)
  const scenarioCostBase = baseMetrics.costBase;
  const scenarioCommission = baseMetrics.commission; // Commission is recalculated based on new price in some cases
  // But per RF-05 AC-5: "WHILE applying a discount, THE system SHALL preserve the original Cost_Base and commission structure unchanged"
  // This means we use the original cost structure
  const scenarioCostTotal = baseMetrics.costTotal;

  // Calculate scenario profit and margin
  const scenarioProfit = calculateProfit(scenarioPrice, scenarioCostTotal);
  const scenarioMarginPercent = calculateMarginPercent(scenarioProfit, scenarioPrice);

  // Calculate deltas
  const profitDelta = scenarioProfit.minus(baseMetrics.profit);
  const marginDelta = scenarioMarginPercent.minus(baseMetrics.marginPercent);

  // Classify scenario
  const scenarioMarginNumber = scenarioMarginPercent.toNumber();
  const classification = classifyRentability(scenarioMarginNumber, thresholds);

  // Build Result_Contract
  const result = createResultContract(
    {
      price: product.price,
      cost: baseMetrics.costTotal,
      profit: baseMetrics.profit,
      marginPercent: baseMetrics.marginPercent,
      currency: product.currency || 'ARS'
    },
    {
      price: scenarioPrice,
      cost: scenarioCostTotal,
      profit: scenarioProfit,
      marginPercent: scenarioMarginPercent
    },
    {
      profitPerUnit: profitDelta,
      marginPoints: marginDelta
    },
    classification,
    thresholds
  );

  return result;
}

/**
 * Simulate a 2x1 promotion (buy two, pay for one)
 * 
 * Per RFC-06:
 * - Revenue per operation: price × 1 (customer pays for one unit)
 * - Cost per operation: costBase × 2 (business delivers two units)
 * - Commission is calculated on the single price charged
 * - Profit per operation: revenue - (cost × 2 + commission)
 * - Margin per operation: (profit / revenue) × 100
 * - Profit per unit: profit / 2
 * 
 * @param {Object} product - Product object
 * @param {Object} thresholds - Rentability thresholds { safe, caution }
 * @param {Function} classifyRentability - Classification function
 * @returns {Object} Result_Contract with per-operation and per-unit metrics
 * @throws {Error} If inputs are invalid or price is 0/negative
 * 
 * Requirements: RF-06, Req-6
 * 
 * Example:
 * Input: cafe_mediano { price: 2500, costInsumos: 800, costEmpaque: 150, costOperativo: 400 }
 * Cost base = 1350 per unit
 * Operation: 2 units delivered for price of 1 unit = 2500
 * Operation cost = 1350 × 2 = 2700
 * Operation profit = 2500 - 2700 = -200
 * Per unit profit = -200 / 2 = -100
 * Classification: unprofitable
 */
function simulate2x1Promotion(product, thresholds, classifyRentability) {
  if (!product) {
    throw new Error('Product is required');
  }

  if (product.price <= 0) {
    throw new Error('cannot simulate 2x1 for free or negative price');
  }

  // Calculate base scenario
  const baseMetrics = calculateMarginForProduct(product);

  // Per RFC-06 AC-1:
  // - operation_revenue = base_price × 1
  // - operation_cost = cost_per_unit × 2
  // - operation_profit = operation_revenue - operation_cost
  // - operation_margin_percent = (operation_profit ÷ operation_revenue) × 100
  // - average_profit_per_unit = operation_profit ÷ 2
  // - average_margin_per_unit = operation_margin_percent (identical)

  const priceDecimal = new Decimal(product.price);
  
  // Revenue is the price of one unit (what customer pays)
  const operationRevenue = priceDecimal;

  // Cost is costBase × 2 (we deliver two units)
  // Per RFC-06 AC-1: commission is on single price
  const costPerUnit = baseMetrics.costBase;
  const operationCost = costPerUnit.times(2);

  // Profit per operation
  const operationProfit = operationRevenue.minus(operationCost);

  // Margin percent per operation
  const operationMarginPercent = calculateMarginPercent(operationProfit, operationRevenue);

  // Average profit per unit (divide operation by 2)
  const averageProfitPerUnit = operationProfit.dividedBy(2);

  // For Result_Contract, we show:
  // - base: current single-unit scenario
  // - scenario: per-transaction metrics (but divided by 2 for per-unit)
  // Per RFC-06 AC-2: delta.profitPerUnit is average_profit_per_unit - base_profit

  const profitDelta = averageProfitPerUnit.minus(baseMetrics.profit);
  const marginDelta = operationMarginPercent.minus(baseMetrics.marginPercent);

  // Classify based on operation margin
  const scenarioMarginNumber = operationMarginPercent.toNumber();
  const classification = classifyRentability(scenarioMarginNumber, thresholds);

  // Build Result_Contract
  const result = createResultContract(
    {
      price: product.price,
      cost: baseMetrics.costTotal,
      profit: baseMetrics.profit,
      marginPercent: baseMetrics.marginPercent,
      currency: product.currency || 'ARS'
    },
    {
      price: operationRevenue,
      cost: operationCost,
      profit: averageProfitPerUnit,
      marginPercent: operationMarginPercent
    },
    {
      profitPerUnit: profitDelta,
      marginPoints: marginDelta
    },
    classification,
    thresholds
  );

  // Add additional context for transaction metrics
  result.additionalContext = {
    promotionType: '2x1',
    transactionMetrics: {
      unitsDelivered: 2,
      unitsCharged: 1,
      operationRevenue: operationRevenue.toNumber(),
      operationCost: operationCost.toNumber(),
      operationProfit: operationProfit.toNumber(),
      operationMarginPercent: operationMarginPercent.toNumber()
    }
  };

  return result;
}

/**
 * Simulate a combo promotion (bundled products)
 * 
 * Per RFC-07:
 * - combo_revenue = SUM(product_price × quantity) × (1 - combo_discount_percent ÷ 100)
 * - combo_cost = SUM(product_cost × quantity)
 * - combo_profit = combo_revenue - combo_cost
 * - combo_margin_percent = (combo_profit ÷ combo_revenue) × 100
 * 
 * @param {Array} products - Array of product objects
 * @param {Array} quantities - Array of quantities (must match products length)
 * @param {number} comboDiscountPercent - Discount on combo total (0-100, default 0)
 * @param {Object} thresholds - Rentability thresholds { safe, caution }
 * @param {Function} classifyRentability - Classification function
 * @returns {Object} Result_Contract with itemized breakdown
 * @throws {Error} If inputs are invalid or any productId is missing
 * 
 * Requirements: RF-07, Req-7
 * 
 * Example output includes itemized array:
 * {
 *   ...Result_Contract fields...,
 *   itemized: [
 *     { productId: "cafe_mediano", quantity: 1, price: 2500, cost: 1350, revenue: 2500, profitContribution: 1150 },
 *     { productId: "medialuna", quantity: 2, price: 1200, cost: 500, revenue: 2400, profitContribution: 1900 }
 *   ]
 * }
 */
function simulateCombo(products, quantities, comboDiscountPercent = 0, thresholds, classifyRentability) {
  if (!Array.isArray(products) || !Array.isArray(quantities)) {
    throw new Error('products and quantities must be arrays');
  }

  if (products.length === 0 || quantities.length === 0) {
    throw new Error('products and quantities arrays must not be empty');
  }

  if (products.length !== quantities.length) {
    throw new Error('products and quantities arrays must have the same length');
  }

  if (comboDiscountPercent < 0 || comboDiscountPercent > 100) {
    throw new Error('combo discount must be between 0 and 100%');
  }

  // Calculate totals for all products in combo
  let comboRevenueBefore = new Decimal(0);
  let comboCost = new Decimal(0);
  const itemized = [];

  for (let i = 0; i < products.length; i++) {
    const product = products[i];
    const quantity = quantities[i];

    if (!product) {
      throw new Error(`Product at index ${i} is missing`);
    }

    if (typeof quantity !== 'number' || quantity < 1 || !Number.isInteger(quantity)) {
      throw new Error(`Quantity at index ${i} must be a positive integer >= 1`);
    }

    // Calculate this product's contribution
    const baseMetrics = calculateMarginForProduct(product);
    const productQuantity = new Decimal(quantity);
    const productPrice = new Decimal(product.price);

    const itemRevenue = productPrice.times(productQuantity);
    const itemCost = baseMetrics.costTotal.times(productQuantity);
    const itemProfit = itemRevenue.minus(itemCost);

    comboRevenueBefore = comboRevenueBefore.plus(itemRevenue);
    comboCost = comboCost.plus(itemCost);

    itemized.push({
      productId: product.productId,
      name: product.name,
      quantity,
      price: product.price,
      cost: baseMetrics.costTotal.toNumber(),
      revenue: itemRevenue.toNumber(),
      profitContribution: itemProfit.toNumber()
    });
  }

  // Apply combo discount to total revenue
  const discountDecimal = new Decimal(comboDiscountPercent);
  const discountFactor = new Decimal(1).minus(discountDecimal.dividedBy(100));
  const comboRevenue = comboRevenueBefore.times(discountFactor);

  // Calculate combo metrics
  const comboProfit = comboRevenue.minus(comboCost);

  let comboMarginPercent;
  if (comboRevenue.lte(0)) {
    // Per RFC-07 AC-6: "IF combo_revenue is zero or negative, THE system SHALL correctly compute negative margin and classify as unprofitable"
    comboMarginPercent = new Decimal(-100);
  } else {
    comboMarginPercent = calculateMarginPercent(comboProfit, comboRevenue);
  }

  // Calculate base scenario (sum of individual product margins at current prices)
  let baseTotalRevenue = new Decimal(0);
  let baseTotalCost = new Decimal(0);
  let baseTotalProfit = new Decimal(0);

  for (let i = 0; i < products.length; i++) {
    const product = products[i];
    const quantity = new Decimal(quantities[i]);
    const baseMetrics = calculateMarginForProduct(product);

    const productRevenue = new Decimal(product.price).times(quantity);
    const productCost = baseMetrics.costTotal.times(quantity);
    const productProfit = baseMetrics.profit.times(quantity);

    baseTotalRevenue = baseTotalRevenue.plus(productRevenue);
    baseTotalCost = baseTotalCost.plus(productCost);
    baseTotalProfit = baseTotalProfit.plus(productProfit);
  }

  // Calculate base margin (weighted average)
  const baseMarginPercent = baseTotalRevenue.lte(0)
    ? new Decimal(-100)
    : calculateMarginPercent(baseTotalProfit, baseTotalRevenue);

  // Calculate deltas
  const profitDelta = comboProfit.minus(baseTotalProfit);
  const marginDelta = comboMarginPercent.minus(baseMarginPercent);

  // Classify scenario
  const scenarioMarginNumber = comboMarginPercent.toNumber();
  const classification = classifyRentability(scenarioMarginNumber, thresholds);

  // Build Result_Contract
  const result = createResultContract(
    {
      price: baseTotalRevenue,
      cost: baseTotalCost,
      profit: baseTotalProfit,
      marginPercent: baseMarginPercent,
      currency: products[0].currency || 'ARS'
    },
    {
      price: comboRevenue,
      cost: comboCost,
      profit: comboProfit,
      marginPercent: comboMarginPercent
    },
    {
      profitPerUnit: profitDelta, // For combo, this is profit per combo
      marginPoints: marginDelta
    },
    classification,
    thresholds
  );

  // Add itemized breakdown and combo details
  result.additionalContext = {
    promotionType: 'combo',
    comboDiscountPercent,
    itemized
  };

  return result;
}

/**
 * Find the target price required to achieve a desired margin percentage
 * 
 * Formula: required_price = cost_total ÷ (1 - targetMarginPercent ÷ 100)
 * 
 * This is the inverse of the margin calculation. Given a target margin and current costs,
 * we solve for the price that achieves that margin.
 * 
 * Math:
 *   margin_percent = ((price - cost) ÷ price) × 100
 *   margin_percent ÷ 100 = (price - cost) ÷ price
 *   margin_percent ÷ 100 = 1 - (cost ÷ price)
 *   (cost ÷ price) = 1 - (margin_percent ÷ 100)
 *   price = cost ÷ (1 - margin_percent ÷ 100)
 * 
 * @param {Object} product - Product object with pricing and cost information
 * @param {number} targetMarginPercent - Desired margin percentage (0-100, exclusive)
 * @param {Object} thresholds - Rentability thresholds { safe, caution }
 * @param {Function} classifyRentability - Classification function
 * @returns {Object} Result_Contract with required_price to achieve target
 * @throws {Error} If targetMarginPercent is 100 or >= 100 (impossible)
 * 
 * Requirements: RF-08, Req-8
 * 
 * Example:
 * Input: cafe_mediano { price: 2500, cost: 1350 }, targetMargin: 40%
 * Output: required_price = 1350 ÷ (1 - 0.40) = 1350 ÷ 0.60 = 2250
 * At 2250, margin = (2250 - 1350) ÷ 2250 × 100 = 40%
 */
function findTargetPrice(product, targetMarginPercent, thresholds, classifyRentability) {
  if (!product) {
    throw new Error('Product is required');
  }

  if (targetMarginPercent >= 100) {
    throw new Error('cannot calculate price for 100% margin (would require infinite price)');
  }

  if (targetMarginPercent < 0) {
    throw new Error('target margin must be non-negative');
  }

  // Calculate base scenario
  const baseMetrics = calculateMarginForProduct(product);

  // Calculate required price using the formula:
  // required_price = cost_total ÷ (1 - targetMargin% ÷ 100)
  const targetMarginDecimal = new Decimal(targetMarginPercent);
  const marginFactor = new Decimal(1).minus(targetMarginDecimal.dividedBy(100));

  if (marginFactor.lte(0)) {
    throw new Error('invalid target margin: results in non-positive divisor');
  }

  const requiredPrice = baseMetrics.costTotal.dividedBy(marginFactor);

  // Verify the target is achievable (by calculating margin at required price)
  const profit = requiredPrice.minus(baseMetrics.costTotal);
  const verifyMargin = calculateMarginPercent(profit, requiredPrice);

  // Calculate deltas
  const priceIncrease = requiredPrice.minus(new Decimal(product.price));
  const marginDelta = verifyMargin.minus(baseMetrics.marginPercent);

  // Classify scenario
  const classification = classifyRentability(targetMarginPercent, thresholds);

  // Build Result_Contract
  const result = createResultContract(
    {
      price: product.price,
      cost: baseMetrics.costTotal,
      profit: baseMetrics.profit,
      marginPercent: baseMetrics.marginPercent,
      currency: product.currency || 'ARS'
    },
    {
      price: requiredPrice,
      cost: baseMetrics.costTotal,
      profit: profit,
      marginPercent: verifyMargin
    },
    {
      profitPerUnit: profit.minus(baseMetrics.profit),
      marginPoints: marginDelta
    },
    classification,
    thresholds
  );

  // Add target margin context
  result.additionalContext = {
    targetMarginPercent,
    formulaUsed: 'price = cost ÷ (1 - targetMargin%)',
    priceIncrease: priceIncrease.toNumber()
  };

  return result;
}

/**
 * Calculate break-even price for a scenario with units delivered vs units charged
 * 
 * This helper function calculates the price per charge needed to achieve a target margin
 * when units delivered ≠ units charged (e.g., 2x1 promotion or multi-unit deals).
 * 
 * Formula:
 *   revenue_per_charge = price_per_charge × unitsCharged
 *   cost_per_charge = costPerUnit × unitsDelivered
 *   profit_per_charge = revenue_per_charge - cost_per_charge
 *   margin = (profit ÷ revenue) × 100
 * 
 *   Solving for price_per_charge given target margin:
 *   price_per_charge = (costPerUnit × unitsDelivered) ÷ (1 - targetMargin% ÷ 100) ÷ unitsCharged
 * 
 * @param {Object} product - Product object with cost information
 * @param {number} targetMarginPercent - Target margin percentage (0-100, exclusive)
 * @param {number} unitsDelivered - Number of units delivered per charge (default 1)
 * @param {number} unitsCharged - Number of units charged per charge (default 1)
 * @returns {Object} { pricePerCharge, margin, revenue, cost }
 * @throws {Error} If inputs are invalid
 * 
 * Requirements: RF-06 (for 2x1), RF-07 (for combos)
 * 
 * Example (2x1 promotion):
 * Input: costPerUnit = 1350, unitsDelivered = 2, unitsCharged = 1, targetMargin = 0
 * Required margin for break-even is 0% (no profit)
 * pricePerCharge = (1350 × 2) ÷ (1 - 0) ÷ 1 = 2700
 * At price 2700: margin = (2700 - 2700) ÷ 2700 × 100 = 0%
 */
function calculateBreakEvenPrice(product, targetMarginPercent, unitsDelivered = 1, unitsCharged = 1) {
  if (!product) {
    throw new Error('Product is required');
  }

  if (typeof unitsDelivered !== 'number' || unitsDelivered < 1 || !Number.isInteger(unitsDelivered)) {
    throw new Error('unitsDelivered must be a positive integer >= 1');
  }

  if (typeof unitsCharged !== 'number' || unitsCharged < 1 || !Number.isInteger(unitsCharged)) {
    throw new Error('unitsCharged must be a positive integer >= 1');
  }

  if (targetMarginPercent >= 100) {
    throw new Error('cannot calculate break-even for 100% margin');
  }

  // Calculate cost per unit
  const baseMetrics = calculateMarginForProduct(product);
  const costPerUnit = baseMetrics.costTotal;

  // Total cost for unitsDelivered
  const totalCost = costPerUnit.times(new Decimal(unitsDelivered));

  // Solve for price per charge:
  // revenue = price × unitsCharged
  // margin = (revenue - cost) ÷ revenue × 100
  // profit = revenue - cost = price × unitsCharged - totalCost
  // margin% = (price × unitsCharged - totalCost) ÷ (price × unitsCharged) × 100
  // Solving: price = totalCost ÷ (1 - margin% ÷ 100) ÷ unitsCharged

  const marginFactor = new Decimal(1).minus(new Decimal(targetMarginPercent).dividedBy(100));
  const pricePerCharge = totalCost.dividedBy(marginFactor).dividedBy(new Decimal(unitsCharged));

  // Verify by calculating actual margin
  const revenue = pricePerCharge.times(new Decimal(unitsCharged));
  const profit = revenue.minus(totalCost);
  const margin = calculateMarginPercent(profit, revenue);

  return {
    pricePerCharge: pricePerCharge.toNumber(),
    margin: margin.toNumber(),
    revenue: revenue.toNumber(),
    cost: totalCost.toNumber(),
    profitPerCharge: profit.toNumber(),
    profitPerUnit: profit.dividedBy(new Decimal(unitsDelivered)).toNumber()
  };
}

module.exports = {
  applyDiscount,
  simulateDiscountScenario,
  simulate2x1Promotion,
  simulateCombo,
  findTargetPrice,
  calculateBreakEvenPrice
};
