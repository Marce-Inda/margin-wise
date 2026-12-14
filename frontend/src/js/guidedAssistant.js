/** Rules for the optional manual demo. Calculations stay in ManualClient. */

function normalizeGuidedText(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replaceAll('×', 'x').trim();
}

function readGuidedScenario(message, products, previous = {}, expected) {
  const text = normalizeGuidedText(message);
  const draft = { ...previous };
  const ask = (next, prompt) => ({ draft, next, prompt });
  const has2x1 = /\b(?:2\s*(?:x|por)\s*1|dos por uno)\b/.test(text);
  const percentages = [...text.matchAll(/(-?\d+(?:[.,]\d+)?)\s*(?:%|por ciento\b)/g)];
  const hasDiscount = /\bdescuentos?\b/.test(text) || percentages.length > 0;
  const productNames = products.map(({ name }) => name).join(', ');

  if (/\b(?:combos?|margen objetivo)\b/.test(text)) {
    return ask('type', 'Acá podemos probar un descuento o un 2×1. ¿Cuál querés simular?');
  }
  if (has2x1 && hasDiscount) {
    delete draft.type;
    return ask('type', 'Probemos una promoción por vez. ¿Querés calcular un descuento o un 2×1?');
  }
  if (has2x1 || hasDiscount) {
    draft.type = has2x1 ? '2x1' : 'discount';
  }

  const words = new Set(text.match(/[a-z]+/g) || []);
  const matches = products.filter((product) => {
    const firstWord = normalizeGuidedText(product.name).split(/\s+/)[0];
    return words.has(firstWord) || words.has(`${firstWord}s`);
  });
  if (matches.length === 1) {
    draft.productId = matches[0].productId;
  } else if (matches.length > 1) {
    delete draft.productId;
  }

  const bareNumber = text.match(/^(-?\d+(?:[.,]\d+)?)\s*[.!?]?$/)?.[1];
  const explicitQuantity = text.match(/(?:^|\s)(-?\d+(?:[.,]\d+)?)\s*(?:unidades?|cafes?|cortados?|medialunas?)\b/)?.[1];
  const quantity = explicitQuantity ?? (expected === 'quantity' ? bareNumber : undefined);
  if (quantity !== undefined) draft.quantity = Number(quantity.replace(',', '.'));

  if (percentages.length > 1) {
    delete draft.discountPercent;
  } else {
    const discount = percentages[0]?.[1] ?? (expected === 'discount' ? bareNumber : undefined);
    if (discount !== undefined) draft.discountPercent = Number(discount.replace(',', '.'));
  }

  if (!draft.type) return ask('type', '¿Querés probar un descuento o una promoción 2×1?');
  if (!draft.productId) return ask('product', `¿De qué producto? Elegí uno del catálogo: ${productNames}.`);
  if (draft.type === 'discount' && !(draft.discountPercent >= 0 && draft.discountPercent < 100)) {
    return ask('discount', '¿Qué porcentaje de descuento querés aplicar? Ingresá un valor desde 0 hasta menos de 100.');
  }

  const validQuantity = Number.isSafeInteger(draft.quantity) && draft.quantity >= 1;
  if (draft.type === '2x1' && (!validQuantity || draft.quantity % 2 !== 0)) {
    return ask('quantity', '¿Cuántas unidades vas a entregar? Para el 2×1 ingresá un número par de al menos 2.');
  }
  if (!validQuantity) return ask('quantity', '¿Cuántas unidades vas a vender? Ingresá un entero de al menos 1.');

  const product = products.find(({ productId }) => productId === draft.productId);
  const offer = draft.type === '2x1' ? 'promoción 2×1' : `descuento del ${draft.discountPercent.toLocaleString('es-AR')} %`;
  return ask(null, `Entendí: ${offer} para ${product.name}, con ${draft.quantity} ${draft.quantity === 1 ? 'unidad' : 'unidades'}. ¿Calculamos?`);
}

function explainGuidedResult(result, scenario, formatCurrency) {
  const { base, additionalContext } = result;
  const { quantity } = scenario;
  const money = (amount) => formatCurrency(amount, base.currency || 'ARS');
  const outcome = (profit) => profit < 0 ? `una pérdida de ${money(-profit)}` : `una ganancia de ${money(profit)}`;
  const comparison = `Al precio habitual, el mismo volumen daría ${outcome(base.profit * quantity)}.`;

  if (scenario.type === '2x1') {
    const { operationRevenue, operationCost, operationProfit } = additionalContext.transactionMetrics;
    const promotions = quantity / 2;
    return `Por cada par cobrás ${money(operationRevenue)} y gastás ${money(operationCost)}. ` +
      `Con ${promotions} ${promotions === 1 ? 'promoción' : 'promociones'} obtenés ${outcome(operationProfit * promotions)}. ${comparison}`;
  }

  const { price, cost, profit } = result.scenario;
  return `Con el descuento, cobrás ${money(price)} y gastás ${money(cost)} por unidad. ` +
    `Al vender ${quantity} ${quantity === 1 ? 'unidad' : 'unidades'} obtenés ${outcome(profit * quantity)}. ${comparison}`;
}

class ManualGuidedAssistant {
  constructor(panel, products, calculate) {
    const form = panel.querySelector('form');
    const input = panel.querySelector('#asistente-consulta');
    const reply = panel.querySelector('#asistente-respuesta');
    const confirm = panel.querySelector('#asistente-confirmar');
    const restart = panel.querySelector('#asistente-reiniciar');
    let draft = {};
    let expected;

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!input.value.trim()) return;

      const step = readGuidedScenario(input.value, products, draft, expected);
      draft = step.draft;
      expected = step.next;
      input.value = '';
      reply.textContent = step.prompt;
      confirm.hidden = expected !== null;
      restart.hidden = false;
      (expected === null ? confirm : input).focus();
    });

    input.addEventListener('input', () => { confirm.hidden = true; });

    confirm.addEventListener('click', async () => {
      if (confirm.hidden || confirm.disabled) return;
      const controls = [...form.elements, confirm];
      controls.forEach((control) => { control.disabled = true; });
      try {
        await calculate(draft);
        draft = {};
        expected = undefined;
        confirm.hidden = true;
        reply.textContent = 'Resultado listo. Podés iniciar otra consulta o revisar el detalle de la simulación.';
      } catch {
        reply.textContent = 'No se pudo calcular. Revisá los datos o usá el formulario manual.';
      } finally {
        controls.forEach((control) => { control.disabled = false; });
      }
    });

    restart.addEventListener('click', () => {
      draft = {};
      expected = undefined;
      input.value = '';
      reply.textContent = '';
      confirm.hidden = true;
      restart.hidden = true;
      input.focus();
    });

    panel.hidden = false;
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { readGuidedScenario, explainGuidedResult, ManualGuidedAssistant };
}
