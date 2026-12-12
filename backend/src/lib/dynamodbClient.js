/**
 * DynamoDB Integration Client
 *
 * Provides functions for storing and retrieving products and scenarios from DynamoDB.
 * Handles errors gracefully and includes in-memory caching (60-second TTL) for performance.
 *
 * Requirements: RF-01, Req-17
 */

const { DynamoDBClient, GetItemCommand, ScanCommand, PutItemCommand } = require("@aws-sdk/client-dynamodb");
const { marshall, unmarshall } = require("@aws-sdk/util-dynamodb");
const { validateProduct } = require("./validation");
const { getConfig } = require("../config/env");

/**
 * In-memory cache for products (60-second TTL).
 * Optional optimization to reduce DynamoDB read load.
 */
class ProductCache {
  constructor(ttlMs = 60000) {
    this.cache = new Map();
    this.ttlMs = ttlMs;
  }

  set(key, value) {
    this.cache.set(key, {
      value,
      expiresAt: Date.now() + this.ttlMs
    });
  }

  get(key) {
    const item = this.cache.get(key);
    if (!item) {
      return null;
    }

    if (Date.now() > item.expiresAt) {
      this.cache.delete(key);
      return null;
    }

    return item.value;
  }

  invalidate(key) {
    this.cache.delete(key);
  }

  clear() {
    this.cache.clear();
  }
}

/**
 * Map AWS DynamoDB error names to structured error codes.
 * Timeouts and capacity exceptions → DYNAMODB_UNAVAILABLE.
 * Table not found → DYNAMODB_UNAVAILABLE (service-level failure).
 *
 * @param {string} awsErrorName
 * @returns {string}
 */
function mapErrorCode(awsErrorName) {
  const unavailableCodes = new Set([
    "TimeoutError",
    "ProvisionedThroughputExceededException",
    "ResourceNotFoundException",
    "RequestExpired",
    "ServiceUnavailable",
    "InternalServerError"
  ]);

  if (unavailableCodes.has(awsErrorName)) {
    return "DYNAMODB_UNAVAILABLE";
  }

  const specificMap = {
    "ValidationException": "DYNAMODB_VALIDATION_ERROR",
    "ConditionalCheckFailedException": "DYNAMODB_CONDITION_FAILED",
    "ItemCollectionSizeLimitExceededException": "DYNAMODB_ITEM_SIZE_EXCEEDED"
  };

  return specificMap[awsErrorName] || "DYNAMODB_ERROR";
}

/**
 * Return a user-friendly error message for a DynamoDB error.
 *
 * @param {Error} err
 * @returns {string}
 */
function getUserMessage(err) {
  const messageMap = {
    "TimeoutError": "Database request timed out. Please try again.",
    "ProvisionedThroughputExceededException": "Database is temporarily overloaded. Please try again in a moment.",
    "ResourceNotFoundException": "Database table not found. Please contact support.",
    "ValidationException": "Invalid database request. Please check your input.",
    "ConditionalCheckFailedException": "Database constraint violation. The item may already exist.",
    "ItemCollectionSizeLimitExceededException": "Item exceeds size limits. Please reduce the data size."
  };

  return messageMap[err.name] || (err.message || "An error occurred with the database");
}

/**
 * DynamoDB client for MarginWise.
 *
 * Uses the low-level @aws-sdk/client-dynamodb with @aws-sdk/util-dynamodb for marshalling.
 */
class MarginWiseDynamoDBClient {
  /**
   * @param {object|null} config - Optional config override (for testing). Defaults to getConfig().
   */
  constructor(config = null) {
    this.config = config || getConfig();
    this.dynamodbClient = new DynamoDBClient({ region: this.config.awsRegion });
    this.cache = new ProductCache(60000); // 60-second TTL
  }

  /**
   * Load a single product by ID from DynamoDB.
   *
   * Returns the product object, or throws PRODUCT_NOT_FOUND if absent.
   * Results are cached for 60 seconds.
   *
   * Requirements: RF-01, Req-17 AC-2
   *
   * @param {string} productId
   * @returns {Promise<object>} Product object
   * @throws {{ error: true, code: string, message: string }}
   */
  async loadProduct(productId) {
    if (!productId || typeof productId !== "string") {
      throw {
        error: true,
        code: "VALIDATION_ERROR",
        message: "productId must be a non-empty string"
      };
    }

    // Serve from cache when available
    const cached = this.cache.get(productId);
    if (cached !== null) {
      return cached;
    }

    try {
      const command = new GetItemCommand({
        TableName: this.config.dynamodbTableName,
        Key: marshall({ productId })
      });

      const response = await this.dynamodbClient.send(command);

      if (!response.Item) {
        throw {
          error: true,
          code: "PRODUCT_NOT_FOUND",
          message: `Product "${productId}" was not found`
        };
      }

      const product = unmarshall(response.Item);
      this.cache.set(productId, product);
      return product;
    } catch (err) {
      // Re-throw structured errors (PRODUCT_NOT_FOUND, VALIDATION_ERROR, etc.)
      if (err.error === true) {
        throw err;
      }

      const code = mapErrorCode(err.name);
      const message = getUserMessage(err);

      console.error(`[dynamodbClient] loadProduct error for "${productId}":`, {
        code,
        awsError: err.name,
        timestamp: new Date().toISOString()
      });

      throw { error: true, code, message };
    }
  }

  /**
   * List all products from DynamoDB with optional filtering.
   *
   * Requirements: RF-01, Req-13 AC-1, Req-17 AC-1
   *
   * @param {"all"|"demo"|"custom"} [filter="all"]
   * @returns {Promise<object[]>} Array of product objects
   * @throws {{ error: true, code: string, message: string }}
   */
  async listProducts(filter = "all") {
    try {
      const command = new ScanCommand({
        TableName: this.config.dynamodbTableName
      });

      const response = await this.dynamodbClient.send(command);

      if (!response.Items || response.Items.length === 0) {
        return [];
      }

      const products = response.Items.map(item => unmarshall(item));

      if (filter === "demo") {
        return products.filter(p => this._isDemoProduct(p));
      }
      if (filter === "custom") {
        return products.filter(p => !this._isDemoProduct(p));
      }

      return products;
    } catch (err) {
      if (err.error === true) {
        throw err;
      }

      const code = mapErrorCode(err.name);
      const message = getUserMessage(err);

      console.error("[dynamodbClient] listProducts error:", {
        code,
        awsError: err.name,
        timestamp: new Date().toISOString()
      });

      throw { error: true, code, message };
    }
  }

  /**
   * Create a new product in DynamoDB.
   *
   * Validates the product, then checks for a conflicting productId before writing.
   *
   * Requirements: RF-01, Req-1 AC-4, Req-13 AC-3, Req-17 AC-1
   *
   * @param {object} product
   * @returns {Promise<object>} Created product (with createdAt / updatedAt)
   * @throws {{ error: true, code: string, message: string, errors?: object }}
   */
  async createProduct(product) {
    // Validate inputs first
    const validation = validateProduct(product);
    if (!validation.valid) {
      throw {
        error: true,
        code: "VALIDATION_ERROR",
        message: "Product validation failed",
        errors: validation.errors
      };
    }

    // Check for duplicate productId
    let existing = null;
    try {
      existing = await this.loadProduct(product.productId);
    } catch (err) {
      // PRODUCT_NOT_FOUND is expected — means it's safe to create
      if (err.code !== "PRODUCT_NOT_FOUND") {
        throw err;
      }
    }

    if (existing !== null) {
      throw {
        error: true,
        code: "PRODUCT_ALREADY_EXISTS",
        message: `Product with ID "${product.productId}" already exists`
      };
    }

    try {
      const now = new Date().toISOString();
      const productWithMetadata = {
        ...product,
        createdAt: now,
        updatedAt: now
      };

      const command = new PutItemCommand({
        TableName: this.config.dynamodbTableName,
        Item: marshall(productWithMetadata)
      });

      await this.dynamodbClient.send(command);

      // Populate cache with the new product
      this.cache.set(product.productId, productWithMetadata);

      return productWithMetadata;
    } catch (err) {
      if (err.error === true) {
        throw err;
      }

      const code = mapErrorCode(err.name);
      const message = getUserMessage(err);

      console.error(`[dynamodbClient] createProduct error for "${product.productId}":`, {
        code,
        awsError: err.name,
        timestamp: new Date().toISOString()
      });

      throw { error: true, code, message };
    }
  }

  /**
   * Save a scenario to DynamoDB (best-effort history store).
   *
   * Non-blocking in the sense that callers may choose not to await this,
   * but errors are still surfaced when awaited.
   * Items are stored with a 30-day TTL.
   *
   * Requirements: RF-01, Req-17 AC-5 (optional)
   *
   * @param {object} scenario
   * @param {string} scenario.scenarioId
   * @param {string} scenario.productId
   * @param {string} scenario.scenarioType
   * @param {object} scenario.parameters
   * @param {object} scenario.result
   * @returns {Promise<object>} Saved scenario with timestamps
   * @throws {{ error: true, code: string, message: string }}
   */
  async saveScenario(scenario) {
    if (!scenario || typeof scenario !== "object") {
      throw {
        error: true,
        code: "VALIDATION_ERROR",
        message: "Scenario must be a non-null object"
      };
    }

    const requiredFields = ["scenarioId", "productId", "scenarioType", "parameters", "result"];
    const missing = requiredFields.filter(f => !(f in scenario));

    if (missing.length > 0) {
      throw {
        error: true,
        code: "VALIDATION_ERROR",
        message: `Scenario is missing required fields: ${missing.join(", ")}`
      };
    }

    try {
      const now = new Date().toISOString();
      const THIRTY_DAYS_S = 30 * 24 * 60 * 60;

      const scenarioWithMetadata = {
        ...scenario,
        createdAt: now,
        updatedAt: now,
        ttl: Math.floor(Date.now() / 1000) + THIRTY_DAYS_S
      };

      const command = new PutItemCommand({
        TableName: this.config.dynamodbScenariosTable,
        Item: marshall(scenarioWithMetadata)
      });

      await this.dynamodbClient.send(command);

      return scenarioWithMetadata;
    } catch (err) {
      if (err.error === true) {
        throw err;
      }

      const code = mapErrorCode(err.name);
      const message = getUserMessage(err);

      console.error(`[dynamodbClient] saveScenario error for "${scenario.scenarioId}":`, {
        code,
        awsError: err.name,
        timestamp: new Date().toISOString()
      });

      throw { error: true, code, message };
    }
  }

  /**
   * Invalidate the product cache.
   *
   * @param {string|null} [productId=null] - Specific product to invalidate. Clears all if omitted.
   */
  invalidateCache(productId = null) {
    if (productId) {
      this.cache.invalidate(productId);
    } else {
      this.cache.clear();
    }
  }

  // ─── Private helpers ────────────────────────────────────────────────────────

  /**
   * Returns true for the three coffee-shop demo products.
   * @private
   */
  _isDemoProduct(product) {
    return ["cafe_mediano", "medialuna", "cortado"].includes(product.productId);
  }

  /**
   * Delegate to module-level helper (exposed on instance for testability).
   * @private
   */
  _mapErrorCode(awsErrorName) {
    return mapErrorCode(awsErrorName);
  }

  /**
   * Delegate to module-level helper (exposed on instance for testability).
   * @private
   */
  _getErrorMessage(err) {
    return getUserMessage(err);
  }
}

module.exports = {
  MarginWiseDynamoDBClient,
  ProductCache,
  createDynamoDBClient: (config) => new MarginWiseDynamoDBClient(config)
};
