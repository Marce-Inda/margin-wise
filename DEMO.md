# MarginWise — Guion de demo

Esta guía no requiere configuración local. Abrí [https://margin-wise-web.amplify.app/](https://margin-wise-web.amplify.app/) en cualquier navegador.

> **Nota sobre los modos:** en Modo Manual (Amplify sin backend), el formulario de simulación manual está visible desde el inicio. El campo de consulta en lenguaje natural requiere el Modo AWS con backend desplegado (issue #6). Todos los pasos de esta guía funcionan en Modo Manual.
>
> **Estado de la versión publicada:** la URL de Amplify puede no estar sirviendo la versión actual de `main`. La última versión pública verificada usaba `js/local.js` y no tenía campo de cantidad en el formulario. La versión actual en `main` usa `js/engine.bundle.js` y `js/manualClient.js`, con campos de cantidad por tipo de escenario. Si los pasos de cantidad no funcionan en Amplify, usá la verificación local: `cd frontend && npm run dev`.

---

## Paso 1 — Margen base del Café Mediano

**Acción:** seleccioná **Café Mediano** en la lista de productos. Elegí **Descuento porcentual**, ingresá **0 %** y cantidad **1**. Hacé clic en **Calcular escenario**.

| Métrica | Valor esperado |
|---------|---------------|
| Precio de venta | ARS 2.500 |
| Costo total | ARS 1.350 |
| Ganancia por unidad | ARS 1.150 |
| Margen | 46,00 % |
| Clasificación | Rentable desde 40 % |
| Frase por cien | "Por cada $100 cobrados, ganás $46,00." |

---

## Paso 2 — Descuento del 20 % con volumen

**Acción:** mismo producto. Ingresá **20 %** de descuento, cantidad **30**. Hacé clic en **Calcular escenario**.

| Métrica | Base | Escenario | Diferencia |
|---------|------|-----------|-----------|
| Precio de venta | ARS 2.500 | ARS 2.000 | −ARS 500 |
| Costo total | ARS 1.350 | ARS 1.350 | ARS 0 |
| Ganancia por unidad | ARS 1.150 | ARS 650 | −ARS 500 |
| Margen | 46,00 % | 32,50 % | −13,5 pp |
| Clasificación | — | Margen reducido desde 20 % hasta menos de 40 % | — |

**Totales para 30 unidades:**

| Total ingresos | Total costos | Total ganancia |
|---------------|-------------|---------------|
| ARS 60.000 | ARS 40.500 | ARS 19.500 |

La ganancia por unidad baja de ARS 1.150 a ARS 650 — una caída del 43 % — aunque el producto sigue siendo rentable. En 30 unidades esa diferencia se amplifica a −ARS 15.000 respecto del precio base.

---

## Paso 3 — Promoción 2×1 con 30 unidades

**Acción:** seleccioná **Promoción 2×1**, ingresá cantidad **30**. Hacé clic en **Calcular escenario**.

| Métrica | Valor esperado |
|---------|---------------|
| Unidades entregadas | 30 |
| Promociones (pares) | 15 |
| Total ingresos | ARS 37.500 |
| Total costos | ARS 40.500 |
| **Total ganancia/pérdida** | **−ARS 3.000** |
| Clasificación | No rentable por debajo de 20 % |

Por cada par entregado: se cobra ARS 2.500 (un café) y se gastan ARS 2.700 (dos cafés). Pérdida de ARS 200 por operación.

---

## Paso 4 — Calculadora de margen objetivo

**Acción:** seleccioná **Margen objetivo**, ingresá **40 %**, cantidad **1**. Hacé clic en **Calcular escenario**.

| Métrica | Valor esperado |
|---------|---------------|
| Precio requerido | ARS 2.250 |
| Costo total | ARS 1.350 |
| Ganancia por unidad | ARS 900 |
| Margen | 40,00 % |
| Clasificación | Rentable desde 40 % |

La fórmula inversa: `precio = costo / (1 − margen%)` → `1.350 / 0,60 = 2.250`.

---

## Qué muestra esta demo

Cuatro escenarios en menos de dos minutos demuestran:

1. El cálculo de margen es exacto y verificable — las mismas entradas siempre dan el mismo resultado.
2. Una promoción puede parecer atractiva y aun así destruir el margen (el 2×1 pasa de +46 % a −8 % por operación).
3. La calculadora inversa da el precio mínimo para mantener un objetivo de rentabilidad.
4. Todo funciona sin backend ni IA — el motor determinista corre en el navegador.

---

Para la narrativa completa del hackatón y la tabla de capacidades, ver [HACKATHON.md](HACKATHON.md).
Para el guion extendido con criterios de evaluación, ver [`docs/05-demo-y-plan-de-implementacion.md`](docs/05-demo-y-plan-de-implementacion.md).
