/**
 * Unit tests for environment variable loading and validation
 * 
 * Tests cover:
 * - loadEnvironment() with defaults and custom values
 * - validateEnvironment() with valid and invalid configurations
 * - getEnvVar() with fallback and required parameters
 * - parseJSONEnv() with valid and invalid JSON
 * 
 * Requirements: Req-9 AC-2, Req-9 AC-3
 */

const {
  loadEnvironment,
  validateEnvironment,
  getEnvVar,
  parseJSONEnv
} = require('../../src/config/env');

describe('Environment Configuration', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    // Save original environment
    jest.resetModules();
    // Clear NODE_ENV and other env vars before each test
    delete process.env.BEDROCK_MODEL_ID;
    delete process.env.DYNAMODB_TABLE_NAME;
    delete process.env.DYNAMODB_SCENARIOS_TABLE;
    delete process.env.DYNAMODB_CONFIG_TABLE;
    delete process.env.AWS_REGION;
    delete process.env.FRONTEND_URL;
    delete process.env.RENTABILITY_THRESHOLD_SAFE;
    delete process.env.RENTABILITY_THRESHOLD_CAUTION;
    delete process.env.RENTABILITY_THRESHOLDS;
    delete process.env.LOG_LEVEL;
    delete process.env.NODE_ENV;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('getEnvVar()', () => {
    it('should return environment variable value when set', () => {
      process.env.TEST_VAR = 'test-value';
      expect(getEnvVar('TEST_VAR')).toBe('test-value');
    });

    it('should return default value when environment variable not set', () => {
      expect(getEnvVar('NONEXISTENT_VAR', 'default-value')).toBe('default-value');
    });

    it('should trim whitespace from string values', () => {
      process.env.TEST_VAR = '  trimmed-value  ';
      expect(getEnvVar('TEST_VAR')).toBe('trimmed-value');
    });

    it('should throw error when required variable is missing', () => {
      expect(() => getEnvVar('REQUIRED_VAR', undefined, true)).toThrow(
        'Required environment variable "REQUIRED_VAR" is not set'
      );
    });

    it('should throw error when required variable is empty string', () => {
      process.env.REQUIRED_VAR = '';
      expect(() => getEnvVar('REQUIRED_VAR', undefined, true)).toThrow(
        'Required environment variable "REQUIRED_VAR" is not set'
      );
    });

    it('should not throw error for optional missing variable', () => {
      expect(() => getEnvVar('OPTIONAL_VAR', 'default', false)).not.toThrow();
    });
  });

  describe('parseJSONEnv()', () => {
    it('should parse valid JSON from environment variable', () => {
      process.env.JSON_VAR = '{"safe": 40, "caution": 20}';
      const result = parseJSONEnv('JSON_VAR');
      expect(result).toEqual({ safe: 40, caution: 20 });
    });

    it('should return default value when JSON variable not set', () => {
      const defaults = { safe: 50, caution: 30 };
      expect(parseJSONEnv('NONEXISTENT_JSON', defaults)).toEqual(defaults);
    });

    it('should return default value when JSON is invalid', () => {
      process.env.INVALID_JSON = '{invalid json}';
      const defaults = { safe: 40, caution: 20 };
      expect(parseJSONEnv('INVALID_JSON', defaults)).toEqual(defaults);
    });

    it('should return empty object as default if not specified', () => {
      expect(parseJSONEnv('NONEXISTENT_JSON')).toEqual({});
    });

    it('should handle JSON arrays', () => {
      process.env.ARRAY_JSON = '[1, 2, 3]';
      const result = parseJSONEnv('ARRAY_JSON');
      expect(result).toEqual([1, 2, 3]);
    });
  });

  describe('validateEnvironment()', () => {
    it('should accept valid configuration', () => {
      const config = {
        bedrockModelId: 'anthropic.claude-3-haiku',
        dynamodbTableName: 'products-table',
        dynamodbScenariosTable: 'scenarios-table',
        dynamodbConfigTable: 'config-table',
        awsRegion: 'us-east-1',
        frontendUrl: 'https://example.com',
        rentabilityThresholdSafe: 40,
        rentabilityThresholdCaution: 20,
        logLevel: 'info',
        environment: 'dev'
      };

      expect(() => validateEnvironment(config)).not.toThrow();
    });

    it('should reject empty bedrockModelId', () => {
      const config = {
        bedrockModelId: '',
        dynamodbTableName: 'products-table',
        dynamodbScenariosTable: 'scenarios-table',
        dynamodbConfigTable: 'config-table',
        awsRegion: 'us-east-1',
        frontendUrl: 'https://example.com',
        rentabilityThresholdSafe: 40,
        rentabilityThresholdCaution: 20,
        logLevel: 'info',
        environment: 'dev'
      };

      expect(() => validateEnvironment(config)).toThrow(/bedrockModelId must not be empty/);
    });

    it('should reject empty table names', () => {
      const config = {
        bedrockModelId: 'model-id',
        dynamodbTableName: '',
        dynamodbScenariosTable: 'scenarios-table',
        dynamodbConfigTable: 'config-table',
        awsRegion: 'us-east-1',
        frontendUrl: 'https://example.com',
        rentabilityThresholdSafe: 40,
        rentabilityThresholdCaution: 20,
        logLevel: 'info',
        environment: 'dev'
      };

      expect(() => validateEnvironment(config)).toThrow(/dynamodbTableName must not be empty/);
    });

    it('should reject invalid AWS region', () => {
      const config = {
        bedrockModelId: 'model-id',
        dynamodbTableName: 'products-table',
        dynamodbScenariosTable: 'scenarios-table',
        dynamodbConfigTable: 'config-table',
        awsRegion: 'invalid-region',
        frontendUrl: 'https://example.com',
        rentabilityThresholdSafe: 40,
        rentabilityThresholdCaution: 20,
        logLevel: 'info',
        environment: 'dev'
      };

      expect(() => validateEnvironment(config)).toThrow(/not a valid AWS region/);
    });

    it('should reject thresholds outside 0-100 range', () => {
      const config = {
        bedrockModelId: 'model-id',
        dynamodbTableName: 'products-table',
        dynamodbScenariosTable: 'scenarios-table',
        dynamodbConfigTable: 'config-table',
        awsRegion: 'us-east-1',
        frontendUrl: 'https://example.com',
        rentabilityThresholdSafe: 150,
        rentabilityThresholdCaution: 20,
        logLevel: 'info',
        environment: 'dev'
      };

      expect(() => validateEnvironment(config)).toThrow(/between 0 and 100/);
    });

    it('should reject safe threshold less than or equal to caution threshold', () => {
      const config = {
        bedrockModelId: 'model-id',
        dynamodbTableName: 'products-table',
        dynamodbScenariosTable: 'scenarios-table',
        dynamodbConfigTable: 'config-table',
        awsRegion: 'us-east-1',
        frontendUrl: 'https://example.com',
        rentabilityThresholdSafe: 20,
        rentabilityThresholdCaution: 20,
        logLevel: 'info',
        environment: 'dev'
      };

      expect(() => validateEnvironment(config)).toThrow(/rentabilityThresholdSafe must be greater than rentabilityThresholdCaution/);
    });

    it('should reject caution threshold of 0', () => {
      const config = {
        bedrockModelId: 'model-id',
        dynamodbTableName: 'products-table',
        dynamodbScenariosTable: 'scenarios-table',
        dynamodbConfigTable: 'config-table',
        awsRegion: 'us-east-1',
        frontendUrl: 'https://example.com',
        rentabilityThresholdSafe: 40,
        rentabilityThresholdCaution: 0,
        logLevel: 'info',
        environment: 'dev'
      };

      expect(() => validateEnvironment(config)).toThrow(/must be greater than 0/);
    });

    it('should reject invalid environment value', () => {
      const config = {
        bedrockModelId: 'model-id',
        dynamodbTableName: 'products-table',
        dynamodbScenariosTable: 'scenarios-table',
        dynamodbConfigTable: 'config-table',
        awsRegion: 'us-east-1',
        frontendUrl: 'https://example.com',
        rentabilityThresholdSafe: 40,
        rentabilityThresholdCaution: 20,
        logLevel: 'info',
        environment: 'invalid'
      };

      expect(() => validateEnvironment(config)).toThrow(/must be one of/);
    });

    it('should validate all valid AWS regions', () => {
      const validRegions = [
        'us-east-1', 'us-east-2', 'us-west-1', 'us-west-2',
        'eu-west-1', 'eu-west-2', 'eu-west-3', 'eu-central-1', 'eu-north-1',
        'ap-northeast-1', 'ap-northeast-2', 'ap-southeast-1', 'ap-southeast-2',
        'ap-south-1', 'ca-central-1', 'sa-east-1'
      ];

      validRegions.forEach(region => {
        const config = {
          bedrockModelId: 'model-id',
          dynamodbTableName: 'products-table',
          dynamodbScenariosTable: 'scenarios-table',
          dynamodbConfigTable: 'config-table',
          awsRegion: region,
          frontendUrl: 'https://example.com',
          rentabilityThresholdSafe: 40,
          rentabilityThresholdCaution: 20,
          logLevel: 'info',
          environment: 'dev'
        };

        expect(() => validateEnvironment(config)).not.toThrow();
      });
    });

    it('should validate all valid environment values', () => {
      ['dev', 'staging', 'prod'].forEach(env => {
        const config = {
          bedrockModelId: 'model-id',
          dynamodbTableName: 'products-table',
          dynamodbScenariosTable: 'scenarios-table',
          dynamodbConfigTable: 'config-table',
          awsRegion: 'us-east-1',
          frontendUrl: 'https://example.com',
          rentabilityThresholdSafe: 40,
          rentabilityThresholdCaution: 20,
          logLevel: 'info',
          environment: env
        };

        expect(() => validateEnvironment(config)).not.toThrow();
      });
    });
  });

  describe('loadEnvironment()', () => {
    it('should load environment variables successfully', () => {
      process.env.BEDROCK_MODEL_ID = 'custom-model-id';
      process.env.DYNAMODB_TABLE_NAME = 'custom-table';
      process.env.AWS_REGION = 'eu-west-1';
      process.env.RENTABILITY_THRESHOLD_SAFE = '50';
      process.env.RENTABILITY_THRESHOLD_CAUTION = '25';
      process.env.FRONTEND_URL = 'https://custom.example.com';
      process.env.LOG_LEVEL = 'debug';
      process.env.NODE_ENV = 'prod';

      // Need to reload the module to pick up new environment variables
      jest.resetModules();
      const freshEnv = require('../../src/config/env');
      const config = freshEnv.loadEnvironment();

      expect(config.bedrockModelId).toBe('custom-model-id');
      expect(config.dynamodbTableName).toBe('custom-table');
      expect(config.awsRegion).toBe('eu-west-1');
      expect(config.rentabilityThresholdSafe).toBe(50);
      expect(config.rentabilityThresholdCaution).toBe(25);
      expect(config.frontendUrl).toBe('https://custom.example.com');
      expect(config.logLevel).toBe('debug');
      expect(config.environment).toBe('prod');
    });

    it('should use default values when environment variables not set', () => {
      // Reload module with clean environment
      jest.resetModules();
      const freshEnv = require('../../src/config/env');
      const config = freshEnv.loadEnvironment();

      expect(config.bedrockModelId).toBe('anthropic.claude-3-haiku-20240307-v1:0');
      expect(config.dynamodbTableName).toBe('marginwise-products-dev');
      expect(config.awsRegion).toBe('us-east-1');
      expect(config.rentabilityThresholdSafe).toBe(40);
      expect(config.rentabilityThresholdCaution).toBe(20);
      expect(config.frontendUrl).toBe('http://localhost:3000');
      expect(config.logLevel).toBe('info');
      expect(config.environment).toBe('dev');
    });

    it('should parse JSON RENTABILITY_THRESHOLDS environment variable', () => {
      process.env.RENTABILITY_THRESHOLDS = '{"safe": 60, "caution": 30}';

      jest.resetModules();
      const freshEnv = require('../../src/config/env');
      const config = freshEnv.loadEnvironment();

      expect(config.rentabilityThresholdSafe).toBe(60);
      expect(config.rentabilityThresholdCaution).toBe(30);
    });

    it('should use individual threshold env vars if JSON parsing fails', () => {
      process.env.RENTABILITY_THRESHOLDS = '{invalid json}';
      process.env.RENTABILITY_THRESHOLD_SAFE = '55';
      process.env.RENTABILITY_THRESHOLD_CAUTION = '25';

      jest.resetModules();
      const freshEnv = require('../../src/config/env');
      const config = freshEnv.loadEnvironment();

      expect(config.rentabilityThresholdSafe).toBe(55);
      expect(config.rentabilityThresholdCaution).toBe(25);
    });

    it('should validate configuration before returning', () => {
      process.env.AWS_REGION = 'invalid-region';

      jest.resetModules();
      const freshEnv = require('../../src/config/env');

      expect(() => freshEnv.loadEnvironment()).toThrow(/not a valid AWS region/);
    });

    it('should return valid configuration object with all required properties', () => {
      jest.resetModules();
      const freshEnv = require('../../src/config/env');
      const config = freshEnv.loadEnvironment();

      expect(config).toHaveProperty('bedrockModelId');
      expect(config).toHaveProperty('dynamodbTableName');
      expect(config).toHaveProperty('dynamodbScenariosTable');
      expect(config).toHaveProperty('dynamodbConfigTable');
      expect(config).toHaveProperty('awsRegion');
      expect(config).toHaveProperty('frontendUrl');
      expect(config).toHaveProperty('rentabilityThresholdSafe');
      expect(config).toHaveProperty('rentabilityThresholdCaution');
      expect(config).toHaveProperty('logLevel');
      expect(config).toHaveProperty('environment');
    });

    it('should handle whitespace in environment variables', () => {
      process.env.BEDROCK_MODEL_ID = '  spaces-around-model  ';
      process.env.DYNAMODB_TABLE_NAME = '  spaces-table  ';

      jest.resetModules();
      const freshEnv = require('../../src/config/env');
      const config = freshEnv.loadEnvironment();

      expect(config.bedrockModelId).toBe('spaces-around-model');
      expect(config.dynamodbTableName).toBe('spaces-table');
    });

    it('should throw error if AWS_REGION has invalid region', () => {
      process.env.AWS_REGION = 'moon-base-1';

      jest.resetModules();
      const freshEnv = require('../../src/config/env');

      expect(() => freshEnv.loadEnvironment()).toThrow();
    });

    it('should throw error if rentability thresholds are invalid', () => {
      process.env.RENTABILITY_THRESHOLD_SAFE = '30';
      process.env.RENTABILITY_THRESHOLD_CAUTION = '40';

      jest.resetModules();
      const freshEnv = require('../../src/config/env');

      expect(() => freshEnv.loadEnvironment()).toThrow(/greater than/);
    });
  });

  describe('Default export', () => {
    it('should export default config loaded at module import', () => {
      jest.resetModules();
      const freshEnv = require('../../src/config/env');

      expect(freshEnv.config).toBeDefined();
      expect(freshEnv.default).toBeDefined();
      expect(freshEnv.config).toEqual(freshEnv.default);
    });
  });
});
