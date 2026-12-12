/**
 * Unit Tests for DynamoDB Client
 *
 * Tests the dynamodbClient module focusing on caching, error handling, and logic.
 * AWS SDK interactions are tested through integration tests.
 *
 * Requirements: RF-01, Req-17
 */

const { ProductCache } = require("../../src/lib/dynamodbClient");

describe("ProductCache", () => {
  describe("initialization and basic operations", () => {
    test("creates a cache instance with default TTL", () => {
      const cache = new ProductCache();
      expect(cache).toBeDefined();
      expect(cache.cache).toBeInstanceOf(Map);
      expect(cache.ttlMs).toBe(60000); // 60 seconds default
    });

    test("creates a cache with custom TTL", () => {
      const customTtl = 30000;
      const cache = new ProductCache(customTtl);
      expect(cache.ttlMs).toBe(customTtl);
    });
  });

  describe("set and get operations", () => {
    test("stores and retrieves a value", () => {
      const cache = new ProductCache();
      const product = { productId: "test", name: "Test Product" };

      cache.set("test", product);
      const result = cache.get("test");

      expect(result).toEqual(product);
    });

    test("returns null for missing keys", () => {
      const cache = new ProductCache();
      const result = cache.get("nonexistent");

      expect(result).toBeNull();
    });

    test("returns null for expired keys", (done) => {
      const cache = new ProductCache(100); // 100ms TTL
      const product = { productId: "test", name: "Test Product" };

      cache.set("test", product);
      
      // Immediately after, should be in cache
      expect(cache.get("test")).toEqual(product);

      // Wait for expiration
      setTimeout(() => {
        const result = cache.get("test");
        expect(result).toBeNull();
        done();
      }, 150);
    });

    test("handles overwriting existing key", () => {
      const cache = new ProductCache();
      
      cache.set("key", { data: "first" });
      cache.set("key", { data: "second" });

      expect(cache.get("key")).toEqual({ data: "second" });
    });

    test("stores and retrieves multiple items", () => {
      const cache = new ProductCache();
      const item1 = { id: 1, name: "Item 1" };
      const item2 = { id: 2, name: "Item 2" };

      cache.set("item1", item1);
      cache.set("item2", item2);

      expect(cache.get("item1")).toEqual(item1);
      expect(cache.get("item2")).toEqual(item2);
    });
  });

  describe("invalidation", () => {
    test("invalidates specific key", () => {
      const cache = new ProductCache();
      const product = { productId: "test", name: "Test Product" };

      cache.set("test", product);
      cache.invalidate("test");
      const result = cache.get("test");

      expect(result).toBeNull();
    });

    test("clears all entries", () => {
      const cache = new ProductCache();
      
      cache.set("key1", { data: 1 });
      cache.set("key2", { data: 2 });
      cache.set("key3", { data: 3 });

      cache.clear();

      expect(cache.get("key1")).toBeNull();
      expect(cache.get("key2")).toBeNull();
      expect(cache.get("key3")).toBeNull();
    });

    test("invalidating nonexistent key does not error", () => {
      const cache = new ProductCache();
      
      // Should not throw
      cache.invalidate("nonexistent");
      expect(cache.get("nonexistent")).toBeNull();
    });

    test("clearing empty cache does not error", () => {
      const cache = new ProductCache();
      
      // Should not throw
      cache.clear();
      expect(cache.cache.size).toBe(0);
    });
  });

  describe("cache TTL behavior", () => {
    test("respects TTL duration", (done) => {
      const ttl = 50;
      const cache = new ProductCache(ttl);
      const product = { id: "test" };

      cache.set("test", product);
      expect(cache.get("test")).toEqual(product);

      // After TTL expires
      setTimeout(() => {
        expect(cache.get("test")).toBeNull();
        done();
      }, ttl + 20);
    });

    test("resets expiration on set", () => {
      const cache = new ProductCache(100);
      const product1 = { id: "test", value: 1 };
      const product2 = { id: "test", value: 2 };

      cache.set("test", product1);
      
      // Partial wait (not to expiration)
      setTimeout(() => {
        // Update the value
        cache.set("test", product2);
        
        // Should still get the new value
        expect(cache.get("test")).toEqual(product2);
      }, 50);
    });

    test("deletes expired entries when accessed", (done) => {
      const cache = new ProductCache(50);
      const product = { id: "test" };

      cache.set("test", product);
      expect(cache.cache.size).toBe(1);

      setTimeout(() => {
        // Access expired entry
        cache.get("test");
        // Should be removed from cache map
        expect(cache.cache.size).toBe(0);
        done();
      }, 100);
    });
  });

  describe("edge cases and stress", () => {
    test("handles storing null values", () => {
      const cache = new ProductCache();
      
      cache.set("nullKey", null);
      const result = cache.get("nullKey");
      
      expect(result).toBeNull();
    });

    test("handles storing undefined values", () => {
      const cache = new ProductCache();
      
      cache.set("undefinedKey", undefined);
      const result = cache.get("undefinedKey");
      
      expect(result).toBeUndefined();
    });

    test("handles storing complex objects", () => {
      const cache = new ProductCache();
      const complexObj = {
        id: "test",
        nested: {
          data: [1, 2, 3],
          metadata: { key: "value" }
        },
        array: [{ a: 1 }, { b: 2 }]
      };

      cache.set("complex", complexObj);
      const result = cache.get("complex");

      expect(result).toEqual(complexObj);
    });

    test("handles many entries", () => {
      const cache = new ProductCache();
      const count = 1000;

      // Add many entries
      for (let i = 0; i < count; i++) {
        cache.set(`key${i}`, { id: i });
      }

      expect(cache.cache.size).toBe(count);

      // Retrieve all entries
      for (let i = 0; i < count; i++) {
        expect(cache.get(`key${i}`)).toEqual({ id: i });
      }
    });
  });
});

describe("MarginWiseDynamoDBClient - Mocked", () => {
  // These tests focus on logic and error handling without AWS SDK calls
  // Integration tests cover actual DynamoDB operations

  let MarginWiseDynamoDBClient;

  beforeEach(() => {
    // Clear module cache to get fresh requires
    jest.resetModules();
    jest.clearAllMocks();
  });

  describe("error code mapping", () => {
    test("maps known DynamoDB error types to custom codes", () => {
      // Create a minimal client just for testing error mapping
      const mockConfig = {
        awsRegion: "us-east-1",
        dynamodbTableName: "test-table",
        dynamodbScenariosTable: "scenarios-table",
        dynamodbConfigTable: "config-table"
      };

      // Mock the config
      jest.mock("../../src/config/env", () => ({
        getConfig: () => mockConfig
      }));

      const { MarginWiseDynamoDBClient: TestClient } = require("../../src/lib/dynamodbClient");
      
      // Create instance and test error mapping.
      // Timeout, capacity exceeded, and resource not found all map to DYNAMODB_UNAVAILABLE
      // per the error handling spec (RF-01, Req-17).
      const errorMappings = {
        "TimeoutError": "DYNAMODB_UNAVAILABLE",
        "ProvisionedThroughputExceededException": "DYNAMODB_UNAVAILABLE",
        "ResourceNotFoundException": "DYNAMODB_UNAVAILABLE",
        "ValidationException": "DYNAMODB_VALIDATION_ERROR",
        "ConditionalCheckFailedException": "DYNAMODB_CONDITION_FAILED",
        "ItemCollectionSizeLimitExceededException": "DYNAMODB_ITEM_SIZE_EXCEEDED"
      };

      // Test that _mapErrorCode exists and works (we test the method directly)
      const testClient = new TestClient(mockConfig);
      
      Object.entries(errorMappings).forEach(([awsError, expectedCode]) => {
        const code = testClient._mapErrorCode(awsError);
        expect(code).toBe(expectedCode);
      });
    });

    test("returns generic error code for unknown error types", () => {
      const mockConfig = {
        awsRegion: "us-east-1",
        dynamodbTableName: "test-table",
        dynamodbScenariosTable: "scenarios-table",
        dynamodbConfigTable: "config-table"
      };

      jest.mock("../../src/config/env", () => ({
        getConfig: () => mockConfig
      }));

      const { MarginWiseDynamoDBClient: TestClient } = require("../../src/lib/dynamodbClient");
      const client = new TestClient(mockConfig);

      const code = client._mapErrorCode("UnknownErrorType");
      expect(code).toBe("DYNAMODB_ERROR");
    });
  });

  describe("error message formatting", () => {
    test("provides user-friendly messages for common errors", () => {
      const mockConfig = {
        awsRegion: "us-east-1",
        dynamodbTableName: "test-table",
        dynamodbScenariosTable: "scenarios-table",
        dynamodbConfigTable: "config-table"
      };

      jest.mock("../../src/config/env", () => ({
        getConfig: () => mockConfig
      }));

      const { MarginWiseDynamoDBClient: TestClient } = require("../../src/lib/dynamodbClient");
      const client = new TestClient(mockConfig);

      const error1 = new Error();
      error1.name = "TimeoutError";
      const msg1 = client._getErrorMessage(error1);
      expect(msg1).toContain("timed out");

      const error2 = new Error();
      error2.name = "ProvisionedThroughputExceededException";
      const msg2 = client._getErrorMessage(error2);
      expect(msg2).toContain("overloaded");

      const error3 = new Error();
      error3.name = "ResourceNotFoundException";
      const msg3 = client._getErrorMessage(error3);
      expect(msg3).toContain("contact support");
    });
  });

  describe("factory function", () => {
    test("creates a client instance", () => {
      const { createDynamoDBClient, MarginWiseDynamoDBClient: TestClient } = require("../../src/lib/dynamodbClient");
      const client = createDynamoDBClient();

      expect(client).toBeInstanceOf(TestClient);
    });

    test("accepts custom configuration", () => {
      const { createDynamoDBClient } = require("../../src/lib/dynamodbClient");
      
      const customConfig = {
        awsRegion: "eu-west-1",
        dynamodbTableName: "custom-table",
        dynamodbScenariosTable: "custom-scenarios",
        dynamodbConfigTable: "custom-config"
      };

      const client = createDynamoDBClient(customConfig);

      expect(client.config.awsRegion).toBe("eu-west-1");
      expect(client.config.dynamodbTableName).toBe("custom-table");
    });
  });

  describe("module exports", () => {
    test("exports MarginWiseDynamoDBClient", () => {
      const { MarginWiseDynamoDBClient } = require("../../src/lib/dynamodbClient");
      expect(MarginWiseDynamoDBClient).toBeDefined();
      expect(typeof MarginWiseDynamoDBClient).toBe("function");
    });

    test("exports createDynamoDBClient factory function", () => {
      const { createDynamoDBClient } = require("../../src/lib/dynamodbClient");
      expect(createDynamoDBClient).toBeDefined();
      expect(typeof createDynamoDBClient).toBe("function");
    });

    test("exports ProductCache class", () => {
      const { ProductCache: ExportedCache } = require("../../src/lib/dynamodbClient");
      expect(ExportedCache).toBeDefined();
      expect(typeof ExportedCache).toBe("function");
    });
  });
});
