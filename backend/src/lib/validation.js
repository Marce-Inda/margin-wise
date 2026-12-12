/**
 * Input Validation Module
 *
 * Provides validation functions for all user inputs to the pricing engine.
 * All functions return structured responses with detailed error information.
 * Validates according to requirements: RF-01, RF-04, Req-1 AC-3, Req-1 AC-4,
 * Req-5 AC-2, RF-33
 */

/**
 * Validates a complete product object
 *
 * Checks all required fields are present, validates types, and validates ranges.
 * Requirement: Req-1 AC-3, Req-1 AC-4, RF-04
 *
 * @param {Object} product - Product object to validate
 * @returns {Object} { valid: boolean, errors: { fieldName: "error message" } }
 */
function validateProduct(product) {
  const errors = {};

  if (!product) {
    return {
      valid: false,
      errors: { product: "Product object is required" }
    };
  }

  // Required fields
  const requiredFields = [
    "productId",
    "name",
    "price",
    "costInsumos",
    "costEmpaque",
    "costOperativo",
    "currency"
  ];

  // Check all required fields are present
  for (const field of requiredFields) {
    if (!(field in product)) {
      errors[field] = `${field} is required`;
    }
  }

  // If critical fields are missing, return early
  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  // Type validation for string fields
  if (typeof product.productId !== "string") {
    errors.productId = "productId must be a string";
  }
  if (typeof product.name !== "string") {
    errors.name = "name must be a string";
  }
  if (typeof product.currency !== "string") {
    errors.currency = "currency must be a string";
  }

  // Type validation for numeric fields
  if (typeof product.price !== "number") {
    errors.price = "price must be a number";
  }
  if (typeof product.costInsumos !== "number") {
    errors.costInsumos = "costInsumos must be a number";
  }
  if (typeof product.costEmpaque !== "number") {
    errors.costEmpaque = "costEmpaque must be a number";
  }
  if (typeof product.costOperativo !== "number") {
    errors.costOperativo = "costOperativo must be a number";
  }

  // Type validation for optional commission fields
  if ("commissionPercent" in product && typeof product.commissionPercent !== "number") {
    errors.commissionPercent = "commissionPercent must be a number";
  }
  if ("commissionFixed" in product && typeof product.commissionFixed !== "number") {
    errors.commissionFixed = "commissionFixed must be a number";
  }

  // Range validation for numeric fields
  if (!Number.isNaN(product.price) && product.price < 0) {
    errors.price = "price must be greater than or equal to 0";
  }
  if (!Number.isNaN(product.costInsumos) && product.costInsumos < 0) {
    errors.costInsumos = "costInsumos must be greater than or equal to 0";
  }
  if (!Number.isNaN(product.costEmpaque) && product.costEmpaque < 0) {
    errors.costEmpaque = "costEmpaque must be greater than or equal to 0";
  }
  if (!Number.isNaN(product.costOperativo) && product.costOperativo < 0) {
    errors.costOperativo = "costOperativo must be greater than or equal to 0";
  }

  // Validate commissionPercent range (0-100)
  if ("commissionPercent" in product) {
    if (!Number.isNaN(product.commissionPercent)) {
      if (product.commissionPercent < 0 || product.commissionPercent > 100) {
        errors.commissionPercent = "commissionPercent must be between 0 and 100";
      }
    }
  }

  // Validate commissionFixed >= 0
  if ("commissionFixed" in product) {
    if (!Number.isNaN(product.commissionFixed) && product.commissionFixed < 0) {
      errors.commissionFixed = "commissionFixed must be greater than or equal to 0";
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors: Object.keys(errors).length === 0 ? undefined : errors
  };
}

/**
 * Validates a discount percentage
 *
 * Checks type is number and value is between 0-100%.
 * Requirement: Req-5 AC-2
 *
 * @param {number} discountPercent - Discount percentage value
 * @returns {Object} { valid: boolean, error: "message" }
 */
function validateDiscount(discountPercent) {
  if (typeof discountPercent !== "number") {
    return {
      valid: false,
      error: "discount must be a number"
    };
  }

  if (Number.isNaN(discountPercent)) {
    return {
      valid: false,
      error: "discount must be a valid number"
    };
  }

  if (discountPercent < 0 || discountPercent > 100) {
    return {
      valid: false,
      error: "discount must be between 0 and 100%"
    };
  }

  return {
    valid: true
  };
}

/**
 * Validates a target margin percentage
 *
 * Checks type is number and value is between 0-100%.
 * Note: 100% margin is mathematically impossible (would require infinite price).
 * Requirement: RF-04
 *
 * @param {number} targetMarginPercent - Target margin percentage value
 * @returns {Object} { valid: boolean, error: "message" }
 */
function validateTargetMargin(targetMarginPercent) {
  if (typeof targetMarginPercent !== "number") {
    return {
      valid: false,
      error: "target margin must be a number"
    };
  }

  if (Number.isNaN(targetMarginPercent)) {
    return {
      valid: false,
      error: "target margin must be a valid number"
    };
  }

  if (targetMarginPercent < 0 || targetMarginPercent >= 100) {
    return {
      valid: false,
      error: "target margin must be between 0 and 100% (exclusive)"
    };
  }

  return {
    valid: true
  };
}

/**
 * Validates a commission percentage
 *
 * Checks type is number and value is between 0-100%.
 * Requirement: RF-04
 *
 * @param {number} value - Commission percentage value
 * @returns {Object} { valid: boolean, error: "message" }
 */
function validateCommissionPercent(value) {
  if (typeof value !== "number") {
    return {
      valid: false,
      error: "commission must be a number"
    };
  }

  if (Number.isNaN(value)) {
    return {
      valid: false,
      error: "commission must be a valid number"
    };
  }

  if (value < 0 || value > 100) {
    return {
      valid: false,
      error: "commission must be between 0 and 100%"
    };
  }

  return {
    valid: true
  };
}

/**
 * Validates a quantity value
 *
 * Checks type is number and value is a positive integer >= 1.
 * Requirement: Req-7 AC-4
 *
 * @param {number} value - Quantity value to validate
 * @returns {Object} { valid: boolean, error: "message" }
 */
function validateQuantity(value) {
  if (typeof value !== "number") {
    return {
      valid: false,
      error: "quantity must be a number"
    };
  }

  if (Number.isNaN(value)) {
    return {
      valid: false,
      error: "quantity must be a valid number"
    };
  }

  if (!Number.isInteger(value)) {
    return {
      valid: false,
      error: "quantity must be an integer"
    };
  }

  if (value < 1) {
    return {
      valid: false,
      error: "quantity must be at least 1"
    };
  }

  return {
    valid: true
  };
}

/**
 * Validates a product ID format
 *
 * Checks format: lowercase alphanumeric, underscore, dash only.
 * Checks length: 1-50 characters.
 * Requirement: Req-1 AC-1
 *
 * @param {string} productId - Product ID to validate
 * @returns {Object} { valid: boolean, error: "message" }
 */
function validateProductId(productId) {
  if (typeof productId !== "string") {
    return {
      valid: false,
      error: "productId must be a string"
    };
  }

  if (productId.length === 0 || productId.length > 50) {
    return {
      valid: false,
      error: "productId must be between 1 and 50 characters"
    };
  }

  // Pattern: lowercase alphanumeric, underscore, dash only
  const validPattern = /^[a-z0-9_-]+$/;
  if (!validPattern.test(productId)) {
    return {
      valid: false,
      error: "productId must contain only lowercase letters, numbers, underscores, and dashes"
    };
  }

  return {
    valid: true
  };
}

/**
 * Validates a promotion type
 *
 * Checks that the promotion type is in the allowed list.
 * Allowed types: simple_discount, 2x1, combo, target_margin
 * Requirement: RF-33
 *
 * @param {string} type - Promotion type to validate
 * @returns {Object} { valid: boolean, error: "message" }
 */
function validatePromotionType(type) {
  const allowedTypes = ["simple_discount", "2x1", "combo", "target_margin"];

  if (typeof type !== "string") {
    return {
      valid: false,
      error: "promotion type must be a string"
    };
  }

  if (!allowedTypes.includes(type)) {
    return {
      valid: false,
      error: `promotion type must be one of: ${allowedTypes.join(", ")}`
    };
  }

  return {
    valid: true
  };
}

module.exports = {
  validateProduct,
  validateDiscount,
  validateTargetMargin,
  validateCommissionPercent,
  validateQuantity,
  validateProductId,
  validatePromotionType
};
