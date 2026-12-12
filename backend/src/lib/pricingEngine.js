const Decimal = require('decimal.js');

/**
 * Pricing Engine for MarginWise
 * 
 * All calculations use Decimal.js for fixed-point precision to ensure
 * deterministic, repeatable results. No floating-point rounding errors.
 * 
 * Requirements: RNF-01 (Exactness, determinism), RF-02, RF-03
 */

/**
 * Calculate the cost base (sum of all cost components)
 * 
 * @param {Object} product - Product object
 * @param {number} product.costInsumos - Cost of ingredients/materials
 * @param {number} product.costEmpaque - Cost of packaging
 * @param {number} product.costOperativo - Allocated operational cost per unit
 * @returns {Decimal} Cost base in full precision (not rounded)
 * @throws {Error} If product or required fields are missing
 */
function calculateCostBase(product) {
  if (!product) {
    throw new Error('Product is required');
  }

  const costInsumos = new Decimal(product.costInsumos || 0);
  const costEmpaque = new Decimal(product.costEmpaque || 0);
  const costOperativo = new Decimal(product.costOperativo || 0);

  return costInsumos.plus(costEmpaque).plus(costOperativo);
}

/**
 * Calculate commission (percentage-based + fixed)
 * 
 * Formula: (price × commissionPercent ÷ 100) + commissionFixed
 * 
 * @param {number} price - Selling price
 * @param {number} commissionPercent - Commission percentage (0-100)
 * @param {number} commissionFixed - Fixed commission amount
 * @returns {Decimal} Total commission in full precision
 * @throws {Error} If price or commission values are invalid
 */
function calculateCommission(price, commissionPercent, commissionFixed) {
  const priceDecimal = new Decimal(price);
  const percentDecimal = new Decimal(commissionPercent || 0);
  const fixedDecimal = new Decimal(commissionFixed || 0);

  if (priceDecimal.isNegative()) {
    throw new Error('Price cannot be negative');
  }

  // (price × commissionPercent ÷ 100) + commissionFixed
  const percentageCommission = priceDecimal
    .times(percentDecimal)
    .dividedBy(100);

  return percentageCommission.plus(fixedDecimal);
}

/**
 * Calculate total cost per unit (cost base + commission)
 * 
 * Formula: costBase + commission
 * 
 * @param {Decimal} costBase - Cost base
 * @param {Decimal} commission - Commission amount
 * @returns {Decimal} Total cost per unit in full precision
 * @throws {Error} If inputs are not Decimal instances
 */
function calculateCostTotal(costBase, commission) {
  if (!(costBase instanceof Decimal) || !(commission instanceof Decimal)) {
    throw new Error('costBase and commission must be Decimal instances');
  }

  return costBase.plus(commission);
}

/**
 * Calculate profit per unit
 * 
 * Formula: price - costTotal
 * 
 * @param {number} price - Selling price
 * @param {Decimal} costTotal - Total cost per unit
 * @returns {Decimal} Profit per unit (can be negative)
 * @throws {Error} If inputs are invalid
 */
function calculateProfit(price, costTotal) {
  if (!(costTotal instanceof Decimal)) {
    throw new Error('costTotal must be a Decimal instance');
  }

  const priceDecimal = new Decimal(price);
  return priceDecimal.minus(costTotal);
}

/**
 * Calculate margin percentage
 * 
 * Formula: (profit ÷ price) × 100
 * 
 * @param {Decimal} profit - Profit per unit
 * @param {Decimal} price - Selling price
 * @returns {Decimal} Margin percentage in full precision
 * @throws {Error} If price <= 0 or inputs invalid
 */
function calculateMarginPercent(profit, price) {
  if (!(profit instanceof Decimal) || !(price instanceof Decimal)) {
    throw new Error('profit and price must be Decimal instances');
  }

  if (price.lte(0)) {
    throw new Error('Cannot calculate margin for price ≤ 0');
  }

  // (profit ÷ price) × 100
  const marginPercent = profit
    .dividedBy(price)
    .times(100);

  // Clamp unrealistic values: <-100, >1000
  if (marginPercent.lt(-100)) {
    return new Decimal(-100);
  }
  if (marginPercent.gt(1000)) {
    return new Decimal(1000);
  }

  return marginPercent;
}

/**
 * Calculate all margin metrics for a product
 * 
 * This is the main public function that orchestrates all calculations.
 * Returns a complete margin analysis with all components.
 * 
 * @param {Object} product - Product object with pricing and cost information
 * @param {string} product.productId - Unique product identifier
 * @param {string} product.name - Product name
 * @param {number} product.price - Current selling price
 * @param {number} product.costInsumos - Ingredient cost
 * @param {number} product.costEmpaque - Packaging cost
 * @param {number} product.costOperativo - Operational cost
 * @param {number} product.commissionPercent - Commission percentage (0-100)
 * @param {number} product.commissionFixed - Fixed commission amount
 * @returns {Object} Complete margin analysis with:
 *   - costBase (Decimal)
 *   - commission (Decimal)
 *   - costTotal (Decimal)
 *   - profit (Decimal)
 *   - marginPercent (Decimal)
 * @throws {Error} If product is invalid or price <= 0
 */
function calculateMarginForProduct(product) {
  if (!product) {
    throw new Error('Product is required');
  }

  if (product.price <= 0) {
    throw new Error('Cannot calculate margin for price ≤ 0');
  }

  const costBase = calculateCostBase(product);
  const commission = calculateCommission(
    product.price,
    product.commissionPercent,
    product.commissionFixed
  );
  const costTotal = calculateCostTotal(costBase, commission);
  const profit = calculateProfit(product.price, costTotal);
  const marginPercent = calculateMarginPercent(profit, new Decimal(product.price));

  return {
    costBase,
    commission,
    costTotal,
    profit,
    marginPercent
  };
}

module.exports = {
  calculateCostBase,
  calculateCommission,
  calculateCostTotal,
  calculateProfit,
  calculateMarginPercent,
  calculateMarginForProduct
};
