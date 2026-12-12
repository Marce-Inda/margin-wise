/**
 * Business Constants for MarginWise
 * Validates: Requirements Req-1 AC-2, RF-08
 */

// Demo products for coffee shop scenario
const DEMO_PRODUCTS = [
  {
    productId: "cafe_mediano",
    name: "Café Mediano",
    price: 2500,
    costInsumos: 800,
    costEmpaque: 150,
    costOperativo: 400,
    commissionPercent: 0,
    commissionFixed: 0,
    currency: "ARS"
  },
  {
    productId: "medialuna",
    name: "Medialuna",
    price: 1500,
    costInsumos: 400,
    costEmpaque: 50,
    costOperativo: 150,
    commissionPercent: 0,
    commissionFixed: 0,
    currency: "ARS"
  },
  {
    productId: "cortado",
    name: "Cortado",
    price: 2000,
    costInsumos: 600,
    costEmpaque: 100,
    costOperativo: 300,
    commissionPercent: 0,
    commissionFixed: 0,
    currency: "ARS"
  }
];

// Rentability thresholds for classification
const DEFAULT_RENTABILITY_THRESHOLDS = {
  safe: 40,
  caution: 20
};

// Allowed promotion types
const ALLOWED_PROMOTION_TYPES = [
  "simple_discount",
  "2x1",
  "combo",
  "target_margin",
  "commission_change"
];

// Allowed intents for natural language interpretation
const ALLOWED_INTENTS = [
  "simulate_discount",
  "simulate_promotion_2x1",
  "find_target_price",
  "simulate_commission_change",
  "simulate_combo"
];

// Default currency for the application
const DEFAULT_CURRENCY = "ARS";

// Confidence threshold for Bedrock interpretation
const BEDROCK_CONFIDENCE_THRESHOLD = 0.8;

// API timeout in milliseconds
const API_TIMEOUT_MS = 30000;

// Cache TTL in seconds
const CACHE_TTL_SECONDS = 60;

// Export all constants as named exports
module.exports = {
  DEMO_PRODUCTS,
  DEFAULT_RENTABILITY_THRESHOLDS,
  ALLOWED_PROMOTION_TYPES,
  ALLOWED_INTENTS,
  DEFAULT_CURRENCY,
  BEDROCK_CONFIDENCE_THRESHOLD,
  API_TIMEOUT_MS,
  CACHE_TTL_SECONDS
};
