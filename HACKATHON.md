# MarginWise — Hackatón

## El problema

Los pequeños negocios pierden dinero en promociones porque no pueden calcular el impacto real antes de publicarlas. Una cafetería puede ofrecer un 2×1 pensando que atrae más clientes, sin saber que por cada dos cafés que entrega cobra el precio de uno y gasta el costo de dos — y termina perdiendo plata en cada venta. MarginWise permite simular cualquier promoción — descuento porcentual, 2×1, combo, margen objetivo — con cálculos exactos y verificables antes de lanzarla.

## Enfoque técnico

La decisión de arquitectura central es separar el cálculo de la interpretación. El motor de precios (`pricingEngine.js`, `formulas.js`) ejecuta fórmulas deterministas: dado el mismo producto y el mismo descuento, siempre devuelve el mismo resultado. Amazon Bedrock (Claude) solo se usa para dos cosas: interpretar la pregunta del usuario en lenguaje natural y generar la explicación en texto simple. El modelo de IA nunca calcula un margen — recibe el resultado calculado por Lambda y lo explica. Esto garantiza que las cifras sean verificables y que el comportamiento de la app no dependa de la disponibilidad de Bedrock.

## Qué se construyó y verificó

- **Motor local en el navegador** (`engine.bundle.js` + `ManualClient`): las mismas fórmulas del backend empaquetadas para correr sin servidor. Permite usar la app desde Amplify sin ninguna configuración AWS.
- **Simulaciones completas**: descuento porcentual, 2×1, combo de productos, calculadora de margen objetivo.
- **Corrección de cantidad en formulario manual**: el lector de cantidad usaba `FormData.get('quantity')` que devolvía siempre el primer campo del DOM (valor 1) independientemente del escenario activo. Corregido para leer el elemento por ID del escenario activo. Verificado con 2, 30 y 31 unidades para 2×1, y valor vacío e inválido.
- **Corrección de frase "Por cada $100 cobrados"**: para el 2×1 ahora usa los `transactionMetrics` (ingreso y ganancia de la operación completa) en lugar del promedio por unidad. Con Café Mediano informa correctamente −$8 por cada $100 cobrados.
- **Corrección de ruta Bedrock**: `interpretScenario` llamaba a `/api/scenario/interpret` que no existe en SAM. Corregido a `/api/query/interpret` (la ruta expuesta por `InterpretScenarioFunction`).
- **Flujo NL con cantidad (issue #6)**: cuando el handler de `interpretScenario` devuelve una cantidad en la respuesta, `_presentResult` llama `renderOperationTotals` con esa cantidad. Para 20 % de descuento y 30 cafés: ingresos ARS 60.000, costos ARS 40.500, ganancia ARS 19.500. Verificado con tests de `handleScenarioQuery` que usan el formato real de respuesta del handler sin llamar directamente a `renderOperationTotals`.
- **Sin doble llamada a Bedrock**: si el handler de `interpretScenario` ya devuelve `result` y `explanation` juntos, `_presentResult` los usa directamente sin hacer una segunda llamada a `explainResult`.
- **Modo manual sin llamadas a `/api/query/explain`**: en modo manual `_presentResult` no llama `explainResult`. La sección de explicación queda vacía sin intentar ninguna conexión de red. Verificado con tests de `_presentResult` y `handleFormBasedScenario` en modo manual, incluyendo el caso 2×1 con 30 cafés.
- **Mejoras de UI**: etiquetas de rentabilidad con texto completo, sección de detalles 2×1 por transacción, totales de operación para escenarios con múltiples unidades.
- **Fallback 503**: en Modo AWS, si el backend no responde, la app activa `ManualClient` automáticamente y muestra un aviso.
- **974 tests de backend** pasando (unitarios e integración).
- **232 tests de frontend** pasando (incluye los nuevos tests del flujo NL con cantidad y del modo manual sin llamadas a Bedrock).
- **Interfaz accesible** WCAG 2.1 AA: navegación por teclado, regiones `aria-live`, contraste ≥ 4.5:1, indicadores de foco visibles.
- **Versión publicada en Amplify**: funciona en Modo Manual. El campo de consulta en lenguaje natural (issue #6) requiere Modo AWS con backend desplegado. La última versión pública visible tenía `js/local.js` y un formulario sin campo de cantidad; eso corresponde a un commit anterior. La versión actual en `main` usa `js/engine.bundle.js`, `js/manualClient.js` y tiene campos de cantidad por escenario. No se puede confirmar el despliegue automático desde Amplify sin verificarlo.

## Tabla de capacidades

| Capacidad | Estado | Notas |
|-----------|--------|-------|
| Cálculo de margen | Implementado | 974 tests backend, 232 tests frontend |
| Simulación de descuento (%) | Implementado | Verificado local: 20 % → ARS 2.000, Diferencia −ARS 500 |
| Simulación 2×1 | Implementado | Bug de cantidad corregido; 30 unidades verificado localmente |
| Simulación combo | Implementado | Múltiples productos y cantidades |
| Calculadora de margen objetivo | Implementado | Fórmula inversa verificada |
| Totales por cantidad de unidades | Implementado | Aplica a todos los tipos de escenario, formulario y NL |
| Fallback 503 a ManualClient | Implementado | Verificado en tests de integración |
| Interfaz accesible WCAG 2.1 AA | Implementado | Reporte en `docs/accessibility-test-report.md` |
| Modo Manual sin llamadas a Bedrock | Implementado | `_presentResult` omite `explainResult` en modo manual; verificado en tests |
| Consultas en lenguaje natural (Bedrock) | Parcial — issue #6 | Ruta corregida a `/api/query/interpret`; flujo NL con cantidad implementado; verificación en Amplify pendiente de despliegue |
| Explicación en texto simple (Bedrock) | Parcial — issue #6 | Sin doble llamada cuando el handler devuelve result+explanation; pendiente despliegue |
| Catálogo en DynamoDB | No verificado | Requiere despliegue AWS; en Modo Manual usa `products.json` local |

## Qué falta para el modo AWS completo

1. Habilitar acceso al modelo Claude en Amazon Bedrock (consola AWS → Model access).
2. Desplegar el backend con `sam deploy` y cargar el catálogo con `scripts/load-test-data.sh`.
3. Configurar `FRONTEND_URL` en `template.yaml` para habilitar CORS.
4. Verificar una consulta real desde Amplify pasando por API Gateway, Lambda y Bedrock.

Mientras ese despliegue no esté verificado, Bedrock y DynamoDB se listan como "No verificado" en la tabla de arriba.

## Separación entre issue #5 y issue #6

**Issue #5 — UX**: mejoras de interfaz: etiquetas de rentabilidad con texto completo, sección de detalles 2×1 por transacción, totales de operación para escenarios con múltiples unidades, frase "Por cada $100 cobrados" correcta para 2×1. No depende de Bedrock ni del backend.

**Issue #6 — Integración Bedrock**: flujo de lenguaje natural completo vía `POST /api/query/interpret`. Incluye: interpretación de la cantidad en la consulta, renderizado de totales desde el flujo NL, omisión de doble llamada a Bedrock cuando el handler ya devuelve `result + explanation`. Esta integración requiere despliegue AWS verificado para confirmarse de extremo a extremo.

---

Para el guion de demo paso a paso con cifras exactas, ver [DEMO.md](DEMO.md).
