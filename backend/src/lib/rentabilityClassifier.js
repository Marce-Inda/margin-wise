/**
 * rentabilityClassifier.js
 *
 * Rentability classification logic for MarginWise.
 * Classifies scenarios as profitable, profitable with reduced margin, or unprofitable
 * based on margin percentage and configurable thresholds.
 *
 * Validates: Requirements RF-09, Req-9 AC-1, Req-9 AC-2, Req-9 AC-3, Req-9 AC-4
 */

/**
 * Classifies a scenario's rentability based on margin percentage and thresholds.
 *
 * Rules:
 * - If marginPercent >= thresholds.safe: return "profitable"
 * - If marginPercent >= thresholds.caution: return "profitable_reduced_margin"
 * - Else: return "unprofitable"
 * - Boundary condition: exactly at threshold goes to higher category (40% = profitable, not reduced)
 *
 * @param {number|Decimal} marginPercent - The calculated margin percentage
 * @param {Object} thresholds - Threshold configuration
 * @param {number} thresholds.safe - Safe margin threshold (default 40, in percent)
 * @param {number} thresholds.caution - Caution margin threshold (default 20, in percent)
 * @returns {string} Classification: "profitable", "profitable_reduced_margin", or "unprofitable"
 * @throws {Error} If marginPercent or thresholds are invalid
 */
function classifyRentability(marginPercent, thresholds) {
  // Convert to number if Decimal type for comparison
  const marginValue = typeof marginPercent === 'object' && marginPercent.toNumber
    ? marginPercent.toNumber()
    : Number(marginPercent);

  // Validate inputs
  if (typeof marginValue !== 'number' || isNaN(marginValue)) {
    throw new Error('Invalid marginPercent: must be a number or Decimal');
  }

  if (!thresholds || typeof thresholds !== 'object') {
    throw new Error('Invalid thresholds: must be an object');
  }

  const { safe, caution } = thresholds;

  if (typeof safe !== 'number' || typeof caution !== 'number') {
    throw new Error('Invalid thresholds: safe and caution must be numbers');
  }

  // Classify based on thresholds (boundary condition: at threshold goes to higher category)
  if (marginValue >= safe) {
    return 'profitable';
  }

  if (marginValue >= caution) {
    return 'profitable_reduced_margin';
  }

  return 'unprofitable';
}

/**
 * Loads and validates rentability thresholds from environment variables.
 *
 * Rules:
 * - Defaults: safe = 40, caution = 20
 * - Validation: safe > caution > 0
 * - Throws error if invalid configuration
 *
 * @param {Object} env - Environment variables object
 * @param {string|number} [env.RENTABILITY_THRESHOLD_SAFE] - Safe threshold (optional)
 * @param {string|number} [env.RENTABILITY_THRESHOLD_CAUTION] - Caution threshold (optional)
 * @returns {Object} { safe: number, caution: number }
 * @throws {Error} If thresholds are invalid or don't satisfy safe > caution > 0
 */
function loadThresholds(env) {
  const DEFAULT_SAFE = 40;
  const DEFAULT_CAUTION = 20;

  // Parse environment variables or use defaults
  let safe = env?.RENTABILITY_THRESHOLD_SAFE;
  let caution = env?.RENTABILITY_THRESHOLD_CAUTION;

  safe = safe !== undefined ? Number(safe) : DEFAULT_SAFE;
  caution = caution !== undefined ? Number(caution) : DEFAULT_CAUTION;

  // Validate that both are numbers
  if (isNaN(safe) || isNaN(caution)) {
    throw new Error(
      'Invalid rentability thresholds: RENTABILITY_THRESHOLD_SAFE and RENTABILITY_THRESHOLD_CAUTION must be valid numbers'
    );
  }

  // Validate threshold relationships: safe > caution > 0
  if (caution <= 0) {
    throw new Error('Invalid rentability thresholds: caution threshold must be greater than 0');
  }

  if (safe <= caution) {
    throw new Error(
      `Invalid rentability thresholds: safe threshold (${safe}) must be greater than caution threshold (${caution})`
    );
  }

  return { safe, caution };
}

/**
 * Returns detailed classification information for display.
 *
 * Maps each classification to a display-friendly object with icon, text, color, and recommendation.
 *
 * @param {string} classification - One of: "profitable", "profitable_reduced_margin", "unprofitable"
 * @returns {Object} Classification details
 * @returns {string} .icon - Visual indicator (✓, ⚠, ✗)
 * @returns {string} .text - User-friendly classification text (Spanish)
 * @returns {string} .color - Color indicator (green, orange, red)
 * @returns {string} .recommendation - Recommended action (Spanish)
 * @throws {Error} If classification is invalid
 */
function getClassificationDetails(classification) {
  const details = {
    profitable: {
      icon: '✓',
      text: 'Rentable',
      color: 'green',
      recommendation: 'Excelente',
    },
    profitable_reduced_margin: {
      icon: '⚠',
      text: 'Margen Reducido',
      color: 'orange',
      recommendation: 'Precaución',
    },
    unprofitable: {
      icon: '✗',
      text: 'No Rentable',
      color: 'red',
      recommendation: 'No recomendado',
    },
  };

  const result = details[classification];

  if (!result) {
    throw new Error(
      `Invalid classification: "${classification}". Must be one of: profitable, profitable_reduced_margin, unprofitable`
    );
  }

  return result;
}

/**
 * Generates a human-readable explanation of threshold boundaries.
 *
 * Returns text explaining the classification thresholds and what they mean.
 * Example: "Margen >= 40% = Rentable; Margen >= 20% = Margen Reducido; Margen < 20% = No Rentable"
 *
 * @param {string} classification - Current classification result
 * @param {Object} thresholds - Threshold configuration
 * @param {number} thresholds.safe - Safe margin threshold
 * @param {number} thresholds.caution - Caution margin threshold
 * @returns {string} Readable explanation of threshold boundaries
 * @throws {Error} If inputs are invalid
 */
function getRentabilityTresholdMessage(classification, thresholds) {
  if (!thresholds || typeof thresholds !== 'object') {
    throw new Error('Invalid thresholds object');
  }

  const { safe, caution } = thresholds;

  if (typeof safe !== 'number' || typeof caution !== 'number') {
    throw new Error('Invalid thresholds: safe and caution must be numbers');
  }

  // Build threshold message in Spanish (following product localization)
  const message = `Margen >= ${safe}% = Rentable; Margen >= ${caution}% = Margen Reducido; Margen < ${caution}% = No Rentable`;

  return message;
}

/**
 * Validates that a classification value is valid.
 *
 * @param {string} classification - Classification to validate
 * @returns {boolean} True if valid, throws error otherwise
 * @throws {Error} If classification is invalid
 */
function validateClassification(classification) {
  const validClassifications = [
    'profitable',
    'profitable_reduced_margin',
    'unprofitable',
  ];

  if (!validClassifications.includes(classification)) {
    throw new Error(
      `Invalid classification: "${classification}". Must be one of: ${validClassifications.join(', ')}`
    );
  }

  return true;
}

module.exports = {
  classifyRentability,
  loadThresholds,
  getClassificationDetails,
  getRentabilityTresholdMessage,
  validateClassification,
};
