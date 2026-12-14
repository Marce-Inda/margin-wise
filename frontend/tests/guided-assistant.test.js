/** @jest-environment jsdom */

const { readFileSync } = require('node:fs');
const path = require('node:path');
const catalog = require('../src/data/products.json');
const { formatCurrency } = require('../src/js/formatter');
const { readGuidedScenario, explainGuidedResult, ManualGuidedAssistant } = require('../src/js/guidedAssistant');

test('pide tipo y cantidad y conserva el producto entre respuestas', () => {
  const first = readGuidedScenario('Quiero hacer una promo para el café', catalog);
  expect(first).toMatchObject({ next: 'type', draft: { productId: 'cafe_mediano' } });
  const offer = readGuidedScenario('dos por uno', catalog, first.draft, first.next);
  expect(offer).toMatchObject({ next: 'quantity', draft: { type: '2x1', productId: 'cafe_mediano' } });
  const odd = readGuidedScenario('29', catalog, offer.draft, offer.next);
  expect(odd.next).toBe('quantity');
  const confirmed = readGuidedScenario('30', catalog, odd.draft, odd.next);
  expect(confirmed).toMatchObject({ next: null, draft: { quantity: 30, type: '2x1', productId: 'cafe_mediano' } });
});

test('extrae los datos completos de un descuento y pide un porcentaje utilizable', () => {
  const invalid = readGuidedScenario('100 % de descuento para 30 cafés medianos', catalog);
  expect(invalid.next).toBe('discount');
  const valid = readGuidedScenario('20', catalog, invalid.draft, invalid.next);
  expect(valid).toMatchObject({ next: null, draft: { discountPercent: 20, quantity: 30, productId: 'cafe_mediano' } });
});

test('no adivina un producto cuando se nombran dos', () => {
  const step = readGuidedScenario('2×1 para 30 cafés y medialunas', catalog);
  expect(step.next).toBe('product');
});

test('la explicación distingue el costo del par, la pérdida y la ganancia habitual', () => {
  const explanation = explainGuidedResult({
    base: { profit: 1150, currency: 'ARS' },
    additionalContext: { transactionMetrics: { operationRevenue: 2500, operationCost: 2700, operationProfit: -200 } },
  }, { type: '2x1', quantity: 30 }, formatCurrency);
  expect(explanation).toMatch(/cada par cobrás .*2\.500.* gastás .*2\.700/);
  expect(explanation).toMatch(/15 promociones.*pérdida de .*3\.000/);
  expect(explanation).toMatch(/precio habitual.*ganancia de .*34\.500/);
});

test('el formulario del asistente espera la confirmación antes de calcular', async () => {
  const html = readFileSync(path.join(__dirname, '../src/index.html'), 'utf8');
  const source = new DOMParser().parseFromString(html, 'text/html');
  document.body.replaceChildren(source.querySelector('#asistente-manual'));
  const panel = document.querySelector('#asistente-manual');
  const calculate = jest.fn().mockResolvedValue(undefined);
  new ManualGuidedAssistant(panel, catalog, calculate);
  const input = panel.querySelector('#asistente-consulta');
  const confirm = panel.querySelector('#asistente-confirmar');
  const form = panel.querySelector('form');

  input.value = '¿Me conviene un 2×1 con 30 cafés medianos?';
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  expect(confirm.hidden).toBe(false);
  expect(calculate).not.toHaveBeenCalled();

  confirm.click();
  await Promise.resolve();
  expect(calculate).toHaveBeenCalledWith({ type: '2x1', productId: 'cafe_mediano', quantity: 30 });
  expect(confirm.hidden).toBe(true);
});
