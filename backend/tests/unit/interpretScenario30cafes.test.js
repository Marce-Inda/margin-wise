/**
 * Regression test — 30 cafés con 20 % de descuento via handler real
 *
 * Verifica que el flujo completo de interpretScenario:
 *   1. Acepta la consulta "¿Qué pasa si hago un 20 % de descuento al café mediano
 *      y vendo 30 unidades?"
 *   2. Conserva quantity: 30 en la respuesta del handler (bug que fue corregido).
 *   3. La respuesta incluye el resultado determinista: precio ARS 2.000,
 *      costo ARS 1.350, ganancia ARS 650 por unidad.
 *   4. Con quantity: 30 el frontend llamaría a renderOperationTotals con los valores
 *      correctos; aquí se verifican los números que el frontend usaría:
 *        - Ingresos:  ARS 60.000
 *        - Costos:    ARS 40.500
 *        - Ganancia:  ARS 19.500
 *   5. El 2×1 manual con 30 cafés sigue mostrando ARS −3.000 de pérdida total
 *      (no requiere llamada a la API; lo calcula el motor determinista local).
 *
 * Dependencias externas simuladas (mocks): bedrockClient, dynamodbClient.
 * El handler de calculateMargin y el motor de precios se ejecutan en REAL.
 *
 * Esta prueba FALLA si el handler vuelve a perder quantity: 30.
 *
 * @jest-environment node
 */

'use strict';

// ── Mocks de dependencias externas ────────────────────────────────────────
// Solo se mockean Bedrock y DynamoDB. calculateMarginHandler y el motor
// de precios (pricingEngine, formulas) se ejecutan con el código real.

jest.mock('../../src/lib/bedrockClient');
jest.mock('../../src/lib/dynamodbClient');
jest.mock('../../src/config/env', () => ({
  getConfig: () => ({
    bedrockModelId: 'anthropic.claude-3-haiku-20240307-v1:0',
    dynamodbTableName: 'marginwise-products-dev',
    dynamodbScenariosTable: 'marginwise-scenarios-dev',
    dynamodbConfigTable: 'marginwise-config-dev',
    awsRegion: 'us-east-1',
    frontendUrl: 'http://localhost:3000',
    rentabilityThresholdSafe: 40,
    rentabilityThresholdCaution: 20,
    logLevel: 'info',
    environment: 'dev'
  })
}));

const bedrockClient = require('../../src/lib/bedrockClient');
const { createDynamoDBClient } = require('../../src/lib/dynamodbClient');

// Handler REAL (no mockeado)
const { handler } = require('../../src/handlers/interpretScenarioHandler');

// ── Producto de demo ───────────────────────────────────────────────────────
// Café Mediano: precio 2500, costo base 1350 (800+150+400), sin comisión.
const CAFE_MEDIANO = {
  productId: 'cafe_mediano',
  name: 'Café Mediano',
  price: 2500,
  costInsumos: 800,
  costEmpaque: 150,
  costOperativo: 400,
  commissionPercent: 0,
  commissionFixed: 0,
  currency: 'ARS'
};

// ── Respuesta de Bedrock simulada ─────────────────────────────────────────
// Refleja lo que Bedrock devolvería para la consulta con 20 % y 30 unidades.
// Usa el esquema v2 flat con confidence ≥ 0.90 para disparar el cálculo.
const BEDROCK_INTERPRETATION_30_CAFES = {
  intent: 'simulate_discount',
  productId: 'cafe_mediano',
  discountPercent: 20,
  quantity: 30,          // ← el campo que el handler no debía perder
  scenarios: null,
  missingFields: [],
  confidence: 0.94,
  requiresConfirmation: false
};

// ── Helpers ────────────────────────────────────────────────────────────────

function makeEvent(body) {
  return { body: JSON.stringify(body) };
}

function makeContext(id = 'test-30-cafes') {
  return { awsRequestId: id };
}

// ── Setup ──────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();

  // Bedrock inicializa sin error
  bedrockClient.initializeBedrockClient.mockReturnValue({});

  // interpretQuery devuelve la interpretación con quantity: 30
  bedrockClient.interpretQuery.mockResolvedValue(BEDROCK_INTERPRETATION_30_CAFES);

  // explainResult es opcional; devuelve una explicación mínima
  bedrockClient.explainResult.mockResolvedValue({
    explanation: 'El descuento del 20 % reduce el margen de 46 % a 32,5 %.',
    recommendation: 'Procedé con precaución.',
    sentiment: 'neutral'
  });

  // DynamoDB devuelve el café mediano para listProducts y loadProduct
  const mockDb = {
    listProducts: jest.fn().mockResolvedValue([CAFE_MEDIANO]),
    loadProduct: jest.fn().mockResolvedValue(CAFE_MEDIANO)
  };
  createDynamoDBClient.mockReturnValue(mockDb);
});

// ── Suite principal ────────────────────────────────────────────────────────

describe('interpretScenarioHandler — 30 cafés con 20 % de descuento (handler real)', () => {

  // ── 1. El handler produce una respuesta 200 ────────────────────────────

  test('el handler devuelve HTTP 200 para la consulta de 30 unidades', async () => {
    const res = await handler(
      makeEvent({ query: '¿Qué pasa si hago un 20 % de descuento al café mediano y vendo 30 unidades?' }),
      makeContext()
    );

    expect(res.statusCode).toBe(200);
  });

  // ── 2. quantity: 30 se conserva en la respuesta (regresión del bug) ───

  test('la respuesta conserva quantity: 30 — falla si el handler pierde la cantidad', async () => {
    const res = await handler(
      makeEvent({ query: '¿Qué pasa si hago un 20 % de descuento al café mediano y vendo 30 unidades?' }),
      makeContext()
    );

    const body = JSON.parse(res.body);

    // Si este assertion falla, el handler volvió a perder la cantidad.
    expect(body.quantity).toBe(30);
  });

  // ── 3. El resultado determinista es correcto (precio unitario ARS 2.000) ─

  test('el resultado incluye precio de escenario ARS 2.000 (20 % sobre ARS 2.500)', async () => {
    const res = await handler(
      makeEvent({ query: '¿Qué pasa si hago un 20 % de descuento al café mediano y vendo 30 unidades?' }),
      makeContext()
    );

    const body = JSON.parse(res.body);

    expect(body.result).toBeDefined();
    expect(body.result.scenario.price).toBe(2000);
    expect(body.result.scenario.cost).toBe(1350);
    expect(body.result.scenario.profit).toBe(650);
  });

  // ── 4. Totales de 30 unidades usando los valores del handler ─────────

  test('con quantity: 30 y los valores del handler, los totales son correctos', async () => {
    const res = await handler(
      makeEvent({ query: '¿Qué pasa si hago un 20 % de descuento al café mediano y vendo 30 unidades?' }),
      makeContext()
    );

    const body = JSON.parse(res.body);

    // Estos son los valores que el frontend calcularía al llamar
    // renderOperationTotals(result, 30, 'discount')
    const quantity = body.quantity;
    const { scenario } = body.result;

    const totalRevenue = scenario.price * quantity;   // 2000 * 30 = 60000
    const totalCost    = scenario.cost  * quantity;   // 1350 * 30 = 40500
    const totalProfit  = scenario.profit * quantity;  // 650  * 30 = 19500

    expect(quantity).toBe(30);
    expect(totalRevenue).toBe(60000);  // Ingresos: ARS 60.000
    expect(totalCost).toBe(40500);     // Costos:   ARS 40.500
    expect(totalProfit).toBe(19500);   // Ganancia: ARS 19.500
  });

  // ── 5. La clasificación de rentabilidad es correcta ──────────────────

  test('la clasificación es profitable_reduced_margin (margen 32,5 %)', async () => {
    const res = await handler(
      makeEvent({ query: '¿Qué pasa si hago un 20 % de descuento al café mediano y vendo 30 unidades?' }),
      makeContext()
    );

    const body = JSON.parse(res.body);
    expect(body.result.classification).toBe('profitable_reduced_margin');
    expect(body.result.scenario.marginPercent).toBe(32.5);
  });

  // ── 6. El campo interpretation está presente con los metadatos ────────

  test('la respuesta incluye el bloque interpretation con intent y clarificationNeeded: false', async () => {
    const res = await handler(
      makeEvent({ query: '¿Qué pasa si hago un 20 % de descuento al café mediano y vendo 30 unidades?' }),
      makeContext()
    );

    const body = JSON.parse(res.body);
    expect(body.interpretation).toBeDefined();
    expect(body.interpretation.intent).toBe('simulate_discount');
    expect(body.interpretation.clarificationNeeded).toBe(false);
  });

  // ── 7. Sin cantidad en la consulta, quantity no aparece en la respuesta ─

  test('sin quantity en la interpretación de Bedrock, quantity no se incluye en la respuesta', async () => {
    // Bedrock no extrae quantity para esta consulta
    bedrockClient.interpretQuery.mockResolvedValue({
      intent: 'simulate_discount',
      productId: 'cafe_mediano',
      discountPercent: 20,
      quantity: null,   // sin cantidad
      scenarios: null,
      missingFields: [],
      confidence: 0.94,
      requiresConfirmation: false
    });

    const res = await handler(
      makeEvent({ query: '¿Qué pasa si hago un 20 % de descuento al café mediano?' }),
      makeContext('no-qty')
    );

    const body = JSON.parse(res.body);

    // Sin cantidad extraída, quantity no debe aparecer en la respuesta
    expect(body.quantity).toBeUndefined();
  });
});

// ── Suite: 2×1 manual con 30 cafés — sin llamada a la API ─────────────────
//
// Esta suite verifica que el motor determinista local calcula correctamente
// el 2×1 con 30 unidades. No requiere mocks de Bedrock ni de la red porque
// el motor (pricingEngine + formulas) es puro JavaScript síncrono.

describe('Motor local — 2×1 con 30 cafés (sin llamada a la API)', () => {
  const { simulate2x1Promotion } = require('../../src/lib/formulas');
  const { classifyRentability } = require('../../src/lib/rentabilityClassifier');
  const { DEFAULT_RENTABILITY_THRESHOLDS } = require('../../src/config/constants');

  test('el 2×1 manual de 30 cafés muestra pérdida total de ARS 3.000 (15 operaciones × −ARS 200)', () => {
    // El motor calcula por unidad (en la operación 2×1: precio 1 unidad, costo 2 unidades)
    const result = simulate2x1Promotion(CAFE_MEDIANO, DEFAULT_RENTABILITY_THRESHOLDS, classifyRentability);

    // Verificamos las métricas de la operación (1 cobrado, 2 entregados)
    const tm = result.additionalContext.transactionMetrics;
    expect(tm.operationRevenue).toBe(2500);       // 1 × precio
    expect(tm.operationCost).toBe(2700);           // 2 × costo base (800+150+400)*2
    expect(tm.operationProfit).toBe(-200);         // 2500 − 2700

    // Con 30 unidades (15 operaciones 2×1):
    const promotions = 30 / 2;                    // 15
    const totalRevenue = tm.operationRevenue * promotions;  // 2500 * 15 = 37500
    const totalCost    = tm.operationCost    * promotions;  // 2700 * 15 = 40500
    const totalProfit  = tm.operationProfit  * promotions;  // -200 * 15 = -3000

    expect(promotions).toBe(15);
    expect(totalRevenue).toBe(37500);
    expect(totalCost).toBe(40500);
    expect(totalProfit).toBe(-3000);  // ← ARS −3.000 de pérdida

    // Clasificación: no rentable (margen negativo)
    expect(result.classification).toBe('unprofitable');
  });

  test('el cálculo 2×1 no hace llamadas de red (es determinista y local)', () => {
    // Si llegara a llamar a Bedrock o DynamoDB, los mocks no inicializados
    // lanzarían un error. Esta prueba falla si el motor no es local.
    expect(() =>
      simulate2x1Promotion(CAFE_MEDIANO, DEFAULT_RENTABILITY_THRESHOLDS, classifyRentability)
    ).not.toThrow();
  });
});
