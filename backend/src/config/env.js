/**
 * Environment variable loading and validation for MarginWise
 * 
 * This module handles loading, validating, and providing sensible defaults
 * for all environment configuration needed by the backend.
 * 
 * Requirements: Req-9 AC-2, Req-9 AC-3
 */

/**
 * Valid AWS regions for validation
 */
const VALID_AWS_REGIONS = [
  'us-east-1', 'us-east-2', 'us-west-1', 'us-west-2',
  'eu-west-1', 'eu-west-2', 'eu-west-3', 'eu-central-1', 'eu-north-1',
  'ap-northeast-1', 'ap-northeast-2', 'ap-southeast-1', 'ap-southeast-2',
  'ap-south-1', 'ca-central-1', 'sa-east-1'
];

/**
 * Get a single environment variable with optional fallback
 * @param {string} name - The environment variable name
 * @param {any} defaultValue - The default value if not set
 * @param {boolean} required - Whether this variable is required
 * @returns {any} The environment variable value or default
 * @throws {Error} If required and missing
 */
function getEnvVar(name, defaultValue, required = false) {
  const value = process.env[name];
  
  if (value === undefined || value === '') {
    if (required) {
      throw new Error(`Required environment variable "${name}" is not set`);
    }
    return defaultValue;
  }
  
  // Trim whitespace from string values
  return typeof value === 'string' ? value.trim() : value;
}

/**
 * Parse a JSON string from an environment variable
 * @param {string} name - The environment variable name
 * @param {object} defaultValue - The default value if parse fails
 * @returns {object} Parsed JSON object or default value
 */
function parseJSONEnv(name, defaultValue = {}) {
  const value = process.env[name];
  
  if (!value) {
    return defaultValue;
  }
  
  try {
    return JSON.parse(value);
  } catch (err) {
    console.error(`Warning: Failed to parse JSON from environment variable "${name}": ${err.message}`);
    return defaultValue;
  }
}

/**
 * Validate the loaded configuration object
 * @param {object} config - The configuration object to validate
 * @throws {Error} If validation fails
 */
function validateEnvironment(config) {
  const errors = [];
  const warnings = [];
  
  // Validate bedrockModelId
  if (!config.bedrockModelId || config.bedrockModelId.trim() === '') {
    errors.push('bedrockModelId must not be empty');
  }
  
  // Validate table names
  if (!config.dynamodbTableName || config.dynamodbTableName.trim() === '') {
    errors.push('dynamodbTableName must not be empty');
  }
  if (!config.dynamodbScenariosTable || config.dynamodbScenariosTable.trim() === '') {
    errors.push('dynamodbScenariosTable must not be empty');
  }
  if (!config.dynamodbConfigTable || config.dynamodbConfigTable.trim() === '') {
    errors.push('dynamodbConfigTable must not be empty');
  }
  
  // Validate AWS region
  if (!VALID_AWS_REGIONS.includes(config.awsRegion)) {
    errors.push(`awsRegion "${config.awsRegion}" is not a valid AWS region`);
  }
  
  // Validate thresholds
  if (typeof config.rentabilityThresholdSafe !== 'number') {
    errors.push('rentabilityThresholdSafe must be a number');
  } else if (config.rentabilityThresholdSafe < 0 || config.rentabilityThresholdSafe > 100) {
    errors.push('rentabilityThresholdSafe must be between 0 and 100');
  }
  
  if (typeof config.rentabilityThresholdCaution !== 'number') {
    errors.push('rentabilityThresholdCaution must be a number');
  } else if (config.rentabilityThresholdCaution < 0 || config.rentabilityThresholdCaution > 100) {
    errors.push('rentabilityThresholdCaution must be between 0 and 100');
  }
  
  // Validate threshold relationship: safe > caution > 0
  if (typeof config.rentabilityThresholdSafe === 'number' && 
      typeof config.rentabilityThresholdCaution === 'number') {
    if (config.rentabilityThresholdSafe <= config.rentabilityThresholdCaution) {
      errors.push('rentabilityThresholdSafe must be greater than rentabilityThresholdCaution');
    }
    if (config.rentabilityThresholdCaution <= 0) {
      errors.push('rentabilityThresholdCaution must be greater than 0');
    }
  }
  
  // Validate environment value
  const validEnvironments = ['dev', 'staging', 'prod'];
  if (!validEnvironments.includes(config.environment)) {
    errors.push(`environment must be one of: ${validEnvironments.join(', ')}`);
  }
  
  // Log warnings for suspicious configurations
  if (config.environment === 'prod' && config.logLevel === 'debug') {
    warnings.push('Warning: logLevel is set to "debug" in production environment. This may leak sensitive information.');
  }
  
  if (config.environment === 'prod' && config.frontendUrl.includes('localhost')) {
    warnings.push('Warning: frontendUrl contains "localhost" in production environment. This will not work for real users.');
  }
  
  // Log warnings
  warnings.forEach(warning => console.warn(warning));
  
  // Throw error if validation failed
  if (errors.length > 0) {
    throw new Error(`Configuration validation failed:\n- ${errors.join('\n- ')}`);
  }
}

/**
 * Load and validate environment variables
 * @returns {object} Configuration object with all required settings
 * @throws {Error} If validation fails
 */
function loadEnvironment() {
  // Load environment variables with defaults
  const bedrockModelId = getEnvVar(
    'BEDROCK_MODEL_ID',
    'anthropic.claude-3-haiku-20240307-v1:0'
  );
  
  const dynamodbTableName = getEnvVar(
    'DYNAMODB_TABLE_NAME',
    'marginwise-products-dev'
  );
  
  const dynamodbScenariosTable = getEnvVar(
    'DYNAMODB_SCENARIOS_TABLE',
    'marginwise-scenarios-dev'
  );
  
  const dynamodbConfigTable = getEnvVar(
    'DYNAMODB_CONFIG_TABLE',
    'marginwise-config-dev'
  );
  
  const awsRegion = getEnvVar(
    'AWS_REGION',
    'us-east-1'
  );
  
  const frontendUrl = getEnvVar(
    'FRONTEND_URL',
    'http://localhost:3000'
  );
  
  // Parse numeric thresholds
  let rentabilityThresholdSafe = 40;
  let rentabilityThresholdCaution = 20;
  
  const thresholdEnv = process.env.RENTABILITY_THRESHOLDS;
  if (thresholdEnv) {
    try {
      const thresholds = JSON.parse(thresholdEnv);
      if (typeof thresholds.safe === 'number') {
        rentabilityThresholdSafe = thresholds.safe;
      }
      if (typeof thresholds.caution === 'number') {
        rentabilityThresholdCaution = thresholds.caution;
      }
    } catch (err) {
      console.error(`Warning: Failed to parse RENTABILITY_THRESHOLDS JSON: ${err.message}`);
    }
  }
  
  // Parse individual threshold environment variables
  const safeEnv = process.env.RENTABILITY_THRESHOLD_SAFE;
  if (safeEnv) {
    const parsed = parseInt(safeEnv, 10);
    if (!isNaN(parsed)) {
      rentabilityThresholdSafe = parsed;
    }
  }
  
  const cautionEnv = process.env.RENTABILITY_THRESHOLD_CAUTION;
  if (cautionEnv) {
    const parsed = parseInt(cautionEnv, 10);
    if (!isNaN(parsed)) {
      rentabilityThresholdCaution = parsed;
    }
  }
  
  const logLevel = getEnvVar(
    'LOG_LEVEL',
    'info'
  );
  
  const environment = getEnvVar(
    'NODE_ENV',
    'dev'
  );
  
  // Create configuration object
  const config = {
    bedrockModelId,
    dynamodbTableName,
    dynamodbScenariosTable,
    dynamodbConfigTable,
    awsRegion,
    frontendUrl,
    rentabilityThresholdSafe,
    rentabilityThresholdCaution,
    logLevel,
    environment
  };
  
  // Validate configuration
  validateEnvironment(config);
  
  return config;
}

// Initialize config lazily to support testing
let cachedConfig = null;

/**
 * Get the loaded configuration (loads on first call)
 * @returns {object} The configuration object
 */
function getConfig() {
  if (!cachedConfig) {
    cachedConfig = loadEnvironment();
  }
  return cachedConfig;
}

module.exports = {
  getConfig,
  loadEnvironment,
  validateEnvironment,
  getEnvVar,
  parseJSONEnv,
  get config() {
    return getConfig();
  },
  get default() {
    return getConfig();
  }
};

// For module-level export compatibility
Object.defineProperty(module.exports, 'config', {
  get: getConfig,
  enumerable: true
});

Object.defineProperty(module.exports, 'default', {
  get: getConfig,
  enumerable: true
});
