/**
 * Integration Tests for DynamodbClient
 *
 * Tests loadProduct() and listProducts() against a mocked AWS SDK.
 * No real DynamoDB connection is required.
 *
 * Requirements: RF-01, Req-17
 */

const { mockClient } = require("aws-sdk-client-mock");
const {
  DynamoDBClient,
  GetItemCommand,
  ScanCommand,
  PutItemCommand
} = require("@aws-sdk/client-dynamodb");
const { marshall } = require("@aws-sdk/util-dynamodb");

const { MarginWiseDynamoDBClient } = require("../../src/lib/dynamodbClient");

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Minimal valid config that bypasses getConfig() / env validation.
 */
const TEST_CONFIG = {
  awsRegion: "us-east-1",
  dynamodbTableName: "test-products",
  dynamodbScenariosTable: "test-scenarios",
  dynamodbConfigTable: "test-config"
};

/** Coffee-shop demo products (mirror of frontend/src/data/products.json). */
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

/** A non-demo (custom) product. */
const CUSTOM_PRODUCT = {
  productId: "tarta_jamon",
  name: "Tarta de Jamón",
  price: 3200,
  costInsumos: 1200,
  costEmpaque: 100,
  costOperativo: 500,
  commissionPercent: 0,
  commissionFixed: 0,
  currency: "ARS"
};

// ─── Mock setup ──────────────────────────────────────────────────────────────

const ddbMock = mockClient(DynamoDBClient);

/** Build the GetItem response shape the SDK returns for a found item. */
function makeGetItemResponse(product) {
  return { Item: marshall(product) };
}

/** Build a GetItem response that simulates "item not found". */
function makeNotFoundResponse() {
  return {}; // response.Item is undefined → not found
}

/** Build a ScanCommand response for an array of products. */
function makeScanResponse(products) {
  return { Items: products.map(p => marshall(p)) };
}

/** Build an empty ScanCommand response (table is empty). */
function makeEmptyScanResponse() {
  return { Items: [] };
}

// ─── Test suites ─────────────────────────────────────────────────────────────

describe("dynamodbClient integration – loadProduct()", () => {
  let client;

  beforeEach(() => {
    ddbMock.reset();
    client = new MarginWiseDynamoDBClient(TEST_CONFIG);
    // Always start with a clean cache so SDK calls are actually made.
    client.invalidateCache();
  });

  // ── Happy path ──────────────────────────────────────────────────────────────

  test("returns the correct product when it exists in DynamoDB", async () => {
    const product = DEMO_PRODUCTS[0]; // cafe_mediano

    ddbMock.on(GetItemCommand).resolves(makeGetItemResponse(product));

    const result = await client.loadProduct(product.productId);

    expect(result).toMatchObject({
      productId: "cafe_mediano",
      name: "Café Mediano",
      price: 2500,
      costInsumos: 800,
      currency: "ARS"
    });
  });

  test("returns all original fields without data loss", async () => {
    const product = DEMO_PRODUCTS[1]; // medialuna

    ddbMock.on(GetItemCommand).resolves(makeGetItemResponse(product));

    const result = await client.loadProduct("medialuna");

    expect(result.productId).toBe("medialuna");
    expect(result.name).toBe("Medialuna");
    expect(result.price).toBe(1500);
    expect(result.costInsumos).toBe(400);
    expect(result.costEmpaque).toBe(50);
    expect(result.costOperativo).toBe(150);
    expect(result.commissionPercent).toBe(0);
    expect(result.commissionFixed).toBe(0);
    expect(result.currency).toBe("ARS");
  });

  // ── Not-found path ──────────────────────────────────────────────────────────

  test("throws PRODUCT_NOT_FOUND when the item is absent in DynamoDB", async () => {
    ddbMock.on(GetItemCommand).resolves(makeNotFoundResponse());

    await expect(client.loadProduct("nonexistent_product")).rejects.toMatchObject({
      error: true,
      code: "PRODUCT_NOT_FOUND"
    });
  });

  test("error message for missing product references the productId", async () => {
    ddbMock.on(GetItemCommand).resolves(makeNotFoundResponse());

    await expect(client.loadProduct("missing_item")).rejects.toMatchObject({
      message: expect.stringContaining("missing_item")
    });
  });

  // ── Input validation path ───────────────────────────────────────────────────

  test("throws VALIDATION_ERROR for empty-string productId", async () => {
    await expect(client.loadProduct("")).rejects.toMatchObject({
      error: true,
      code: "VALIDATION_ERROR"
    });
  });

  test("throws VALIDATION_ERROR for non-string productId", async () => {
    await expect(client.loadProduct(null)).rejects.toMatchObject({
      error: true,
      code: "VALIDATION_ERROR"
    });
  });

  // ── AWS error mapping ───────────────────────────────────────────────────────

  test("maps ProvisionedThroughputExceededException to DYNAMODB_UNAVAILABLE", async () => {
    const awsError = new Error("Throughput exceeded");
    awsError.name = "ProvisionedThroughputExceededException";

    ddbMock.on(GetItemCommand).rejects(awsError);

    await expect(client.loadProduct("cafe_mediano")).rejects.toMatchObject({
      error: true,
      code: "DYNAMODB_UNAVAILABLE"
    });
  });

  test("maps ResourceNotFoundException to DYNAMODB_UNAVAILABLE", async () => {
    const awsError = new Error("Table not found");
    awsError.name = "ResourceNotFoundException";

    ddbMock.on(GetItemCommand).rejects(awsError);

    await expect(client.loadProduct("cafe_mediano")).rejects.toMatchObject({
      error: true,
      code: "DYNAMODB_UNAVAILABLE"
    });
  });

  // ── Caching behaviour ───────────────────────────────────────────────────────

  test("second call for the same productId uses the cache (SDK called once)", async () => {
    const product = DEMO_PRODUCTS[2]; // cortado

    ddbMock.on(GetItemCommand).resolves(makeGetItemResponse(product));

    // Two consecutive reads
    await client.loadProduct("cortado");
    await client.loadProduct("cortado");

    // GetItemCommand should have been sent exactly once due to caching
    expect(ddbMock.commandCalls(GetItemCommand).length).toBe(1);
  });

  test("cache invalidation forces a fresh SDK call", async () => {
    const product = DEMO_PRODUCTS[0];

    ddbMock.on(GetItemCommand).resolves(makeGetItemResponse(product));

    await client.loadProduct("cafe_mediano");
    client.invalidateCache("cafe_mediano");
    await client.loadProduct("cafe_mediano");

    expect(ddbMock.commandCalls(GetItemCommand).length).toBe(2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────

describe("dynamodbClient integration – listProducts()", () => {
  let client;

  beforeEach(() => {
    ddbMock.reset();
    client = new MarginWiseDynamoDBClient(TEST_CONFIG);
    client.invalidateCache();
  });

  // ── No filter (default "all") ───────────────────────────────────────────────

  test("returns all products when no filter is applied", async () => {
    const all = [...DEMO_PRODUCTS, CUSTOM_PRODUCT];

    ddbMock.on(ScanCommand).resolves(makeScanResponse(all));

    const result = await client.listProducts();

    expect(result).toHaveLength(4);
    const ids = result.map(p => p.productId);
    expect(ids).toContain("cafe_mediano");
    expect(ids).toContain("medialuna");
    expect(ids).toContain("cortado");
    expect(ids).toContain("tarta_jamon");
  });

  test("returns all products when filter is explicitly 'all'", async () => {
    const all = [...DEMO_PRODUCTS, CUSTOM_PRODUCT];

    ddbMock.on(ScanCommand).resolves(makeScanResponse(all));

    const result = await client.listProducts("all");

    expect(result).toHaveLength(4);
  });

  test("returns empty array when the table has no items", async () => {
    ddbMock.on(ScanCommand).resolves(makeEmptyScanResponse());

    const result = await client.listProducts();

    expect(result).toEqual([]);
  });

  // ── Demo filter ─────────────────────────────────────────────────────────────

  test("filter 'demo' returns only the three coffee-shop demo products", async () => {
    const all = [...DEMO_PRODUCTS, CUSTOM_PRODUCT];

    ddbMock.on(ScanCommand).resolves(makeScanResponse(all));

    const result = await client.listProducts("demo");

    expect(result).toHaveLength(3);
    result.forEach(p => {
      expect(["cafe_mediano", "medialuna", "cortado"]).toContain(p.productId);
    });
    // Custom product must NOT be included
    expect(result.map(p => p.productId)).not.toContain("tarta_jamon");
  });

  test("filter 'demo' returns empty array when only custom products exist", async () => {
    ddbMock.on(ScanCommand).resolves(makeScanResponse([CUSTOM_PRODUCT]));

    const result = await client.listProducts("demo");

    expect(result).toEqual([]);
  });

  // ── Custom filter ───────────────────────────────────────────────────────────

  test("filter 'custom' returns only non-demo products", async () => {
    const all = [...DEMO_PRODUCTS, CUSTOM_PRODUCT];

    ddbMock.on(ScanCommand).resolves(makeScanResponse(all));

    const result = await client.listProducts("custom");

    expect(result).toHaveLength(1);
    expect(result[0].productId).toBe("tarta_jamon");
  });

  test("filter 'custom' returns empty array when only demo products exist", async () => {
    ddbMock.on(ScanCommand).resolves(makeScanResponse(DEMO_PRODUCTS));

    const result = await client.listProducts("custom");

    expect(result).toEqual([]);
  });

  // ── Product data integrity ──────────────────────────────────────────────────

  test("product fields survive DynamoDB marshalling round-trip", async () => {
    ddbMock.on(ScanCommand).resolves(makeScanResponse([DEMO_PRODUCTS[0]]));

    const [result] = await client.listProducts();

    // Numbers must come back as numbers, not strings
    expect(typeof result.price).toBe("number");
    expect(typeof result.costInsumos).toBe("number");
    expect(result.price).toBe(2500);
  });

  // ── AWS error mapping ───────────────────────────────────────────────────────

  test("propagates DYNAMODB_UNAVAILABLE on ProvisionedThroughputExceededException", async () => {
    const awsError = new Error("Throughput exceeded");
    awsError.name = "ProvisionedThroughputExceededException";

    ddbMock.on(ScanCommand).rejects(awsError);

    await expect(client.listProducts()).rejects.toMatchObject({
      error: true,
      code: "DYNAMODB_UNAVAILABLE"
    });
  });

  test("propagates DYNAMODB_UNAVAILABLE on ResourceNotFoundException", async () => {
    const awsError = new Error("Table not found");
    awsError.name = "ResourceNotFoundException";

    ddbMock.on(ScanCommand).rejects(awsError);

    await expect(client.listProducts()).rejects.toMatchObject({
      error: true,
      code: "DYNAMODB_UNAVAILABLE"
    });
  });

  test("propagates DYNAMODB_VALIDATION_ERROR on ValidationException", async () => {
    const awsError = new Error("Validation failed");
    awsError.name = "ValidationException";

    ddbMock.on(ScanCommand).rejects(awsError);

    await expect(client.listProducts()).rejects.toMatchObject({
      error: true,
      code: "DYNAMODB_VALIDATION_ERROR"
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────

describe("dynamodbClient integration – createProduct()", () => {
  let client;

  beforeEach(() => {
    ddbMock.reset();
    client = new MarginWiseDynamoDBClient(TEST_CONFIG);
    client.invalidateCache();
  });

  // ── Happy path ──────────────────────────────────────────────────────────────

  test("valid product is stored and can be retrieved", async () => {
    const newProduct = {
      productId: "empanada_carne",
      name: "Empanada de Carne",
      price: 1800,
      costInsumos: 600,
      costEmpaque: 80,
      costOperativo: 200,
      commissionPercent: 0,
      commissionFixed: 0,
      currency: "ARS"
    };

    // createProduct calls loadProduct (GetItem) to check for duplicates —
    // respond with not-found so the product can be created.
    ddbMock.on(GetItemCommand).resolves(makeNotFoundResponse());
    // PutItem succeeds
    ddbMock.on(PutItemCommand).resolves({});

    const created = await client.createProduct(newProduct);

    // Returned value must include all original fields
    expect(created).toMatchObject({
      productId: "empanada_carne",
      name: "Empanada de Carne",
      price: 1800,
      costInsumos: 600,
      costEmpaque: 80,
      costOperativo: 200,
      commissionPercent: 0,
      commissionFixed: 0,
      currency: "ARS"
    });

    // Timestamps should have been added
    expect(created.createdAt).toBeDefined();
    expect(created.updatedAt).toBeDefined();

    // After creation the product is in the cache; a subsequent loadProduct
    // must NOT hit DynamoDB again.
    ddbMock.on(GetItemCommand).resolves(makeGetItemResponse(created));
    const loaded = await client.loadProduct("empanada_carne");
    expect(loaded.productId).toBe("empanada_carne");

    // GetItemCommand was called once (the duplicate check), not twice,
    // because the second read is served from cache.
    expect(ddbMock.commandCalls(GetItemCommand).length).toBe(1);
  });

  test("PutItemCommand is sent to DynamoDB when product is valid and unique", async () => {
    const newProduct = {
      productId: "tostado_mixto",
      name: "Tostado Mixto",
      price: 2200,
      costInsumos: 700,
      costEmpaque: 100,
      costOperativo: 300,
      commissionPercent: 0,
      commissionFixed: 0,
      currency: "ARS"
    };

    ddbMock.on(GetItemCommand).resolves(makeNotFoundResponse());
    ddbMock.on(PutItemCommand).resolves({});

    await client.createProduct(newProduct);

    expect(ddbMock.commandCalls(PutItemCommand).length).toBe(1);
  });

  // ── Duplicate productId path ────────────────────────────────────────────────

  test("creating a product with a duplicate productId returns PRODUCT_ALREADY_EXISTS error", async () => {
    // loadProduct will find the existing product (conflict case)
    ddbMock.on(GetItemCommand).resolves(makeGetItemResponse(DEMO_PRODUCTS[0]));

    await expect(client.createProduct(DEMO_PRODUCTS[0])).rejects.toMatchObject({
      error: true,
      code: "PRODUCT_ALREADY_EXISTS"
    });
  });

  test("conflict error message references the duplicate productId", async () => {
    ddbMock.on(GetItemCommand).resolves(makeGetItemResponse(DEMO_PRODUCTS[0]));

    await expect(client.createProduct(DEMO_PRODUCTS[0])).rejects.toMatchObject({
      message: expect.stringContaining("cafe_mediano")
    });
  });

  test("PutItemCommand is NOT sent when productId already exists", async () => {
    ddbMock.on(GetItemCommand).resolves(makeGetItemResponse(DEMO_PRODUCTS[0]));

    await client.createProduct(DEMO_PRODUCTS[0]).catch(() => {});

    expect(ddbMock.commandCalls(PutItemCommand).length).toBe(0);
  });

  // ── Validation path (Req-1 AC-4) ───────────────────────────────────────────

  test("product with missing required field fails validation before storing", async () => {
    const missingName = {
      productId: "sin_nombre",
      // name is missing
      price: 1000,
      costInsumos: 300,
      costEmpaque: 50,
      costOperativo: 100,
      currency: "ARS"
    };

    await expect(client.createProduct(missingName)).rejects.toMatchObject({
      error: true,
      code: "VALIDATION_ERROR"
    });

    // No DynamoDB calls should have been made
    expect(ddbMock.commandCalls(GetItemCommand).length).toBe(0);
    expect(ddbMock.commandCalls(PutItemCommand).length).toBe(0);
  });

  test("validation error includes field-level messages (Req-1 AC-4)", async () => {
    const invalidProduct = {
      productId: "bad_product",
      name: "Bad Product",
      price: -500,         // negative price — invalid
      costInsumos: 300,
      costEmpaque: 50,
      costOperativo: 100,
      currency: "ARS"
    };

    await expect(client.createProduct(invalidProduct)).rejects.toMatchObject({
      error: true,
      code: "VALIDATION_ERROR",
      errors: expect.objectContaining({
        price: expect.any(String)
      })
    });

    // DynamoDB must not be touched when validation fails
    expect(ddbMock.commandCalls(GetItemCommand).length).toBe(0);
    expect(ddbMock.commandCalls(PutItemCommand).length).toBe(0);
  });

  test("product with malformed numeric field (string instead of number) fails validation", async () => {
    const badTypes = {
      productId: "tipo_incorrecto",
      name: "Tipo Incorrecto",
      price: "2500",       // should be a number
      costInsumos: 300,
      costEmpaque: 50,
      costOperativo: 100,
      currency: "ARS"
    };

    await expect(client.createProduct(badTypes)).rejects.toMatchObject({
      error: true,
      code: "VALIDATION_ERROR",
      errors: expect.objectContaining({
        price: expect.any(String)
      })
    });
  });

  test("null product fails validation before any DynamoDB call", async () => {
    await expect(client.createProduct(null)).rejects.toMatchObject({
      error: true,
      code: "VALIDATION_ERROR"
    });

    expect(ddbMock.commandCalls(GetItemCommand).length).toBe(0);
    expect(ddbMock.commandCalls(PutItemCommand).length).toBe(0);
  });

  // ── AWS error mapping ───────────────────────────────────────────────────────

  test("maps ProvisionedThroughputExceededException to DYNAMODB_UNAVAILABLE during PutItem", async () => {
    const awsError = new Error("Throughput exceeded");
    awsError.name = "ProvisionedThroughputExceededException";

    // Duplicate check passes (product does not exist yet)
    ddbMock.on(GetItemCommand).resolves(makeNotFoundResponse());
    // PutItem fails with an AWS error
    ddbMock.on(PutItemCommand).rejects(awsError);

    await expect(client.createProduct(CUSTOM_PRODUCT)).rejects.toMatchObject({
      error: true,
      code: "DYNAMODB_UNAVAILABLE"
    });
  });
});
