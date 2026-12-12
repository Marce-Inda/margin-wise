/**
 * Unit Tests for validation.js
 *
 * Tests all validation functions with valid inputs, invalid inputs, and edge cases.
 * Requirement: Req-1 AC-3, RF-04, Req-5 AC-2, Req-7 AC-4
 */

const {
  validateProduct,
  validateDiscount,
  validateTargetMargin,
  validateCommissionPercent,
  validateQuantity,
  validateProductId,
  validatePromotionType
} = require("../../src/lib/validation");

describe("validation.js", () => {
  describe("validateProduct", () => {
    const validProduct = {
      productId: "cafe_mediano",
      name: "Café Mediano",
      price: 2500,
      costInsumos: 800,
      costEmpaque: 150,
      costOperativo: 400,
      currency: "ARS"
    };

    it("should accept a valid product with all required fields", () => {
      const result = validateProduct(validProduct);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeUndefined();
    });

    it("should accept a valid product with optional commission fields", () => {
      const product = {
        ...validProduct,
        commissionPercent: 2.5,
        commissionFixed: 50
      };
      const result = validateProduct(product);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeUndefined();
    });

    it("should reject missing required field: productId", () => {
      const { productId, ...product } = validProduct;
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.productId).toBeDefined();
    });

    it("should reject missing required field: price", () => {
      const { price, ...product } = validProduct;
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.price).toBeDefined();
    });

    it("should reject missing multiple required fields", () => {
      const { productId, name, ...product } = validProduct;
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.productId).toBeDefined();
      expect(result.errors.name).toBeDefined();
    });

    it("should reject null product", () => {
      const result = validateProduct(null);
      expect(result.valid).toBe(false);
      expect(result.errors.product).toBeDefined();
    });

    it("should reject undefined product", () => {
      const result = validateProduct(undefined);
      expect(result.valid).toBe(false);
      expect(result.errors.product).toBeDefined();
    });

    it("should reject productId with non-string type", () => {
      const product = { ...validProduct, productId: 123 };
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.productId).toBeDefined();
    });

    it("should reject name with non-string type", () => {
      const product = { ...validProduct, name: null };
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.name).toBeDefined();
    });

    it("should reject currency with non-string type", () => {
      const product = { ...validProduct, currency: 123 };
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.currency).toBeDefined();
    });

    it("should reject price with non-number type", () => {
      const product = { ...validProduct, price: "2500" };
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.price).toBeDefined();
    });

    it("should reject price with negative value", () => {
      const product = { ...validProduct, price: -100 };
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.price).toBeDefined();
    });

    it("should accept price with zero value", () => {
      const product = { ...validProduct, price: 0 };
      const result = validateProduct(product);
      expect(result.valid).toBe(true);
    });

    it("should reject costInsumos with negative value", () => {
      const product = { ...validProduct, costInsumos: -50 };
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.costInsumos).toBeDefined();
    });

    it("should accept costInsumos with zero value", () => {
      const product = { ...validProduct, costInsumos: 0 };
      const result = validateProduct(product);
      expect(result.valid).toBe(true);
    });

    it("should reject costEmpaque with negative value", () => {
      const product = { ...validProduct, costEmpaque: -10 };
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.costEmpaque).toBeDefined();
    });

    it("should reject costOperativo with negative value", () => {
      const product = { ...validProduct, costOperativo: -100 };
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.costOperativo).toBeDefined();
    });

    it("should reject commissionPercent outside range (< 0)", () => {
      const product = { ...validProduct, commissionPercent: -1 };
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.commissionPercent).toBeDefined();
    });

    it("should reject commissionPercent outside range (> 100)", () => {
      const product = { ...validProduct, commissionPercent: 101 };
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.commissionPercent).toBeDefined();
    });

    it("should accept commissionPercent at boundaries", () => {
      const product1 = { ...validProduct, commissionPercent: 0 };
      const product2 = { ...validProduct, commissionPercent: 100 };
      expect(validateProduct(product1).valid).toBe(true);
      expect(validateProduct(product2).valid).toBe(true);
    });

    it("should reject commissionFixed with negative value", () => {
      const product = { ...validProduct, commissionFixed: -50 };
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.commissionFixed).toBeDefined();
    });

    it("should accept commissionFixed with zero value", () => {
      const product = { ...validProduct, commissionFixed: 0 };
      const result = validateProduct(product);
      expect(result.valid).toBe(true);
    });

    it("should handle multiple field errors", () => {
      const product = {
        ...validProduct,
        price: -100,
        costInsumos: -50,
        commissionPercent: 150
      };
      const result = validateProduct(product);
      expect(result.valid).toBe(false);
      expect(result.errors.price).toBeDefined();
      expect(result.errors.costInsumos).toBeDefined();
      expect(result.errors.commissionPercent).toBeDefined();
    });
  });

  describe("validateDiscount", () => {
    it("should accept discount at 0%", () => {
      const result = validateDiscount(0);
      expect(result.valid).toBe(true);
      expect(result.error).toBeUndefined();
    });

    it("should accept discount at 50%", () => {
      const result = validateDiscount(50);
      expect(result.valid).toBe(true);
    });

    it("should accept discount at 100%", () => {
      const result = validateDiscount(100);
      expect(result.valid).toBe(true);
    });

    it("should reject discount below 0%", () => {
      const result = validateDiscount(-10);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("between 0 and 100");
    });

    it("should reject discount above 100%", () => {
      const result = validateDiscount(150);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("between 0 and 100");
    });

    it("should reject non-number discount", () => {
      const result = validateDiscount("50");
      expect(result.valid).toBe(false);
      expect(result.error).toContain("must be a number");
    });

    it("should reject NaN discount", () => {
      const result = validateDiscount(NaN);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("valid number");
    });

    it("should accept fractional discount", () => {
      const result = validateDiscount(33.5);
      expect(result.valid).toBe(true);
    });

    it("should reject null", () => {
      const result = validateDiscount(null);
      expect(result.valid).toBe(false);
    });

    it("should reject undefined", () => {
      const result = validateDiscount(undefined);
      expect(result.valid).toBe(false);
    });
  });

  describe("validateTargetMargin", () => {
    it("should accept margin at 0%", () => {
      const result = validateTargetMargin(0);
      expect(result.valid).toBe(true);
    });

    it("should accept margin at 50%", () => {
      const result = validateTargetMargin(50);
      expect(result.valid).toBe(true);
    });

    it("should accept margin at 99.9%", () => {
      const result = validateTargetMargin(99.9);
      expect(result.valid).toBe(true);
    });

    it("should reject margin at exactly 100%", () => {
      const result = validateTargetMargin(100);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("between 0 and 100");
    });

    it("should reject margin below 0%", () => {
      const result = validateTargetMargin(-5);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("between 0 and 100");
    });

    it("should reject margin above 100%", () => {
      const result = validateTargetMargin(150);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("between 0 and 100");
    });

    it("should reject non-number margin", () => {
      const result = validateTargetMargin("50");
      expect(result.valid).toBe(false);
      expect(result.error).toContain("must be a number");
    });

    it("should reject NaN margin", () => {
      const result = validateTargetMargin(NaN);
      expect(result.valid).toBe(false);
    });

    it("should accept fractional margin", () => {
      const result = validateTargetMargin(40.5);
      expect(result.valid).toBe(true);
    });
  });

  describe("validateCommissionPercent", () => {
    it("should accept commission at 0%", () => {
      const result = validateCommissionPercent(0);
      expect(result.valid).toBe(true);
    });

    it("should accept commission at 2.5%", () => {
      const result = validateCommissionPercent(2.5);
      expect(result.valid).toBe(true);
    });

    it("should accept commission at 100%", () => {
      const result = validateCommissionPercent(100);
      expect(result.valid).toBe(true);
    });

    it("should reject commission below 0%", () => {
      const result = validateCommissionPercent(-1);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("between 0 and 100");
    });

    it("should reject commission above 100%", () => {
      const result = validateCommissionPercent(101);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("between 0 and 100");
    });

    it("should reject non-number commission", () => {
      const result = validateCommissionPercent("2.5");
      expect(result.valid).toBe(false);
      expect(result.error).toContain("must be a number");
    });

    it("should reject NaN commission", () => {
      const result = validateCommissionPercent(NaN);
      expect(result.valid).toBe(false);
    });
  });

  describe("validateQuantity", () => {
    it("should accept quantity of 1", () => {
      const result = validateQuantity(1);
      expect(result.valid).toBe(true);
    });

    it("should accept quantity of 100", () => {
      const result = validateQuantity(100);
      expect(result.valid).toBe(true);
    });

    it("should accept quantity of 1000000", () => {
      const result = validateQuantity(1000000);
      expect(result.valid).toBe(true);
    });

    it("should reject quantity of 0", () => {
      const result = validateQuantity(0);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("at least 1");
    });

    it("should reject negative quantity", () => {
      const result = validateQuantity(-5);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("at least 1");
    });

    it("should reject fractional quantity", () => {
      const result = validateQuantity(2.5);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("integer");
    });

    it("should reject non-number quantity", () => {
      const result = validateQuantity("5");
      expect(result.valid).toBe(false);
      expect(result.error).toContain("must be a number");
    });

    it("should reject NaN quantity", () => {
      const result = validateQuantity(NaN);
      expect(result.valid).toBe(false);
    });

    it("should reject Infinity", () => {
      const result = validateQuantity(Infinity);
      expect(result.valid).toBe(false);
    });

    it("should reject null", () => {
      const result = validateQuantity(null);
      expect(result.valid).toBe(false);
    });
  });

  describe("validateProductId", () => {
    it("should accept valid kebab-case productId", () => {
      const result = validateProductId("cafe-mediano");
      expect(result.valid).toBe(true);
    });

    it("should accept productId with underscores", () => {
      const result = validateProductId("cafe_mediano");
      expect(result.valid).toBe(true);
    });

    it("should accept productId with numbers", () => {
      const result = validateProductId("producto123");
      expect(result.valid).toBe(true);
    });

    it("should accept single character productId", () => {
      const result = validateProductId("a");
      expect(result.valid).toBe(true);
    });

    it("should accept productId at max length (50 chars)", () => {
      const longId = "a".repeat(50);
      const result = validateProductId(longId);
      expect(result.valid).toBe(true);
    });

    it("should reject empty productId", () => {
      const result = validateProductId("");
      expect(result.valid).toBe(false);
      expect(result.error).toContain("between 1 and 50");
    });

    it("should reject productId exceeding 50 characters", () => {
      const tooLongId = "a".repeat(51);
      const result = validateProductId(tooLongId);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("between 1 and 50");
    });

    it("should reject productId with uppercase letters", () => {
      const result = validateProductId("CafeMediano");
      expect(result.valid).toBe(false);
      expect(result.error).toContain("lowercase");
    });

    it("should reject productId with spaces", () => {
      const result = validateProductId("cafe mediano");
      expect(result.valid).toBe(false);
    });

    it("should reject productId with special characters", () => {
      const result = validateProductId("cafe@mediano");
      expect(result.valid).toBe(false);
    });

    it("should reject productId with dots", () => {
      const result = validateProductId("cafe.mediano");
      expect(result.valid).toBe(false);
    });

    it("should reject non-string productId", () => {
      const result = validateProductId(123);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("must be a string");
    });

    it("should accept productId with mixed lowercase and numbers", () => {
      const result = validateProductId("cafe_mediano_2");
      expect(result.valid).toBe(true);
    });

    it("should accept productId with consecutive dashes", () => {
      const result = validateProductId("cafe--mediano");
      expect(result.valid).toBe(true);
    });
  });

  describe("validatePromotionType", () => {
    it("should accept simple_discount", () => {
      const result = validatePromotionType("simple_discount");
      expect(result.valid).toBe(true);
    });

    it("should accept 2x1", () => {
      const result = validatePromotionType("2x1");
      expect(result.valid).toBe(true);
    });

    it("should accept combo", () => {
      const result = validatePromotionType("combo");
      expect(result.valid).toBe(true);
    });

    it("should accept target_margin", () => {
      const result = validatePromotionType("target_margin");
      expect(result.valid).toBe(true);
    });

    it("should reject invalid promotion type", () => {
      const result = validatePromotionType("invalid_promo");
      expect(result.valid).toBe(false);
      expect(result.error).toContain("must be one of");
    });

    it("should reject promotion type with uppercase", () => {
      const result = validatePromotionType("Simple_Discount");
      expect(result.valid).toBe(false);
    });

    it("should reject promotion type with spaces", () => {
      const result = validatePromotionType("simple discount");
      expect(result.valid).toBe(false);
    });

    it("should reject non-string promotion type", () => {
      const result = validatePromotionType(1);
      expect(result.valid).toBe(false);
      expect(result.error).toContain("must be a string");
    });

    it("should reject empty string", () => {
      const result = validatePromotionType("");
      expect(result.valid).toBe(false);
    });

    it("should reject null", () => {
      const result = validatePromotionType(null);
      expect(result.valid).toBe(false);
    });

    it("should include all allowed types in error message", () => {
      const result = validatePromotionType("bad");
      expect(result.error).toContain("simple_discount");
      expect(result.error).toContain("2x1");
      expect(result.error).toContain("combo");
      expect(result.error).toContain("target_margin");
    });
  });
});
