# MarginWise — Hackatón

**Categoría:** Productividad laboral
**Repositorio:** [https://github.com/Marce-Inda/margin-wise](https://github.com/Marce-Inda/margin-wise)
**Demo:** [https://margin-wise-web.amplify.app/](https://margin-wise-web.amplify.app/)

## El problema

Los pequeños negocios pierden dinero en promociones porque no pueden calcular el impacto real antes de publicarlas. Una cafetería puede ofrecer un 2×1 pensando que atrae más clientes, sin saber que por cada dos cafés que entrega cobra el precio de uno y gasta el costo de dos — y termina perdiendo plata en cada venta. MarginWise permite simular cualquier promoción — descuento porcentual, 2×1, combo, margen objetivo — con cálculos exactos y verificables antes de lanzarla.

## Enfoque técnico

La decisión de arquitectura central es separar el cálculo de la interpretación. El motor de precios (`pricingEngine.js`, `formulas.js`) ejecuta fórmulas deterministas: dado el mismo producto y el mismo descuento, siempre devuelve el mismo resultado. Amazon Bedrock (Claude Haiku 4.5) solo se usa para dos cosas: interpretar la pregunta del usuario en lenguaje natural y generar la explicación en texto simple. El modelo de IA nunca calcula un margen — recibe el resultado calculado por Lambda y lo explica. Esto garantiza que las cifras sean verificables y que el comportamiento de la app no dependa de la disponibilidad de Bedrock.

## Qué se construyó y verificó

- **Motor local en el navegador** (`engine.bundle.js` + `ManualClient`): las mismas fórmulas del backend empaquetadas para correr sin servidor. Permite usar la app desde Amplify sin ninguna configuración AWS.
- **Asistente guiado basado en reglas** (`guidedAssistant.js`): interpreta descuentos y 2×1 por reglas (sin IA), solicita los datos pendientes y explica el cálculo local. Funciona directamente en la web publicada.
- **Simulaciones completas**: descuento porcentual, 2×1, combo de productos, calculadora de margen objetivo.
- **Corrección de frase "Por cada $100 cobrados"**: para el 2×1 ahora usa los `transactionMetrics` (ingreso y ganancia de la operación completa) en lugar del promedio por unidad. Con Café Mediano informa correctamente −$8 por cada $100 cobrados.
- **Corrección de ruta Bedrock**: `interpretScenario` llamaba a `/api/scenario/interpret` que no existe en SAM. Corregido a `/api/query/interpret` (la ruta expuesta por `InterpretScenarioFunction`).
- **Flujo NL con cantidad (issue #6)**: cuando el handler de `interpretScenario` devuelve una cantidad en la respuesta, `_presentResult` llama `renderOperationTotals` con esa cantidad. Para 20 % de descuento y 30 cafés: ingresos ARS 60.000, costos ARS 40.500, ganancia ARS 19.500.
- **Sin doble llamada a Bedrock**: si el handler de `interpretScenario` ya devuelve `result` y `explanation` juntos, `_presentResult` los usa directamente sin hacer una segunda llamada a `explainResult`.
- **Modo manual sin llamadas a `/api/query/explain`**: en modo manual `_presentResult` no llama `explainResult`. La sección de explicación queda vacía sin intentar ninguna conexión de red.
- **Mejoras de UI**: etiquetas de rentabilidad con texto completo, sección de detalles 2×1 por transacción, totales de operación para escenarios con múltiples unidades.
- **Fallback 503**: en Modo AWS, si el backend no responde, la app activa `ManualClient` automáticamente y muestra un aviso.
- **983 tests de backend** pasando (unitarios e integración).
- **239 tests de frontend** pasando.
- **Interfaz accesible** WCAG 2.1 AA: navegación por teclado, regiones `aria-live`, contraste ≥ 4.5:1, indicadores de foco visibles.
- **Backend desplegado en `eu-north-1`**: el catálogo en DynamoDB responde con 3 productos. Node.js 22. Modelo configurado: `eu.anthropic.claude-haiku-4-5-20251001-v1:0` (Claude Haiku 4.5).
- **Web publicada en Amplify** por subida manual de ZIP: [https://margin-wise-web.amplify.app/](https://margin-wise-web.amplify.app/). Calcula en el navegador; no está conectada al backend ni usa IA.

## Tabla de capacidades

| Capacidad | Estado | Notas |
|-----------|--------|-------|
| Cálculo de margen | Implementado | 983 tests backend, 239 tests frontend |
| Simulación de descuento (%) | Implementado | Verificado en Amplify: 20 % → ARS 2.000, Diferencia −ARS 500 |
| Simulación 2×1 | Implementado | Verificado en Amplify: 30 unidades, −ARS 3.000 pérdida total |
| Simulación combo | Implementado | Múltiples productos y cantidades |
| Calculadora de margen objetivo | Implementado | Fórmula inversa verificada |
| Asistente guiado (sin IA) | Implementado | Reglas para descuento y 2×1; disponible en Amplify |
| Totales por cantidad de unidades | Implementado | Aplica a todos los tipos de escenario |
| Fallback 503 a ManualClient | Implementado | Verificado en tests de integración |
| Interfaz accesible WCAG 2.1 AA | Implementado | Reporte en `docs/accessibility-test-report.md` |
| Modo Manual sin llamadas a Bedrock | Implementado | `_presentResult` omite `explainResult` en modo manual |
| Catálogo en DynamoDB | Implementado | Backend en `eu-north-1`; 3 productos disponibles vía `GET /api/products` |
| Consultas en lenguaje natural (Bedrock) | No verificado | Ruta `/api/query/interpret` correcta; Bedrock falla por límite de cuota |
| Explicación en texto simple (Bedrock) | No verificado | Mismo motivo; sin doble llamada cuando el handler devuelve result+explanation |

## Qué falta para el modo AWS completo

1. Resolver el límite de cuota de Bedrock en `eu-north-1` para el modelo Claude Haiku 4.5.
2. Verificar una consulta real desde Amplify pasando por API Gateway, Lambda y Bedrock.

El backend está desplegado y DynamoDB responde. El único bloqueo es el acceso a Bedrock.

## Uso de Kiro

El proyecto se desarrolló con Kiro IDE. Lo verificable en el repositorio:

- **`.kiro/steering/`**: cuatro archivos de reglas de desarrollo que definen el stack, la arquitectura, las convenciones y los criterios de documentación.
- **`.kiro/specs/`**: cuatro specs (`marginwise-mvp`, `marginwise-mvp-design`, `marginwise-hackathon`, `marginwise-delivery`) con documentos de requisitos, diseño o tareas.
- **`.kiro/hooks/`**: dos hooks automáticos (`close-issues-after-spec-task.json`, `update-docs-after-spec-task.json`) que se activan al completar tareas de un spec.
- **`.kiro/skills/`**: dos skills instaladas: `actualizar-documentacion` y `cerrar-issues`.

---

## Separación entre issue #5 y issue #6

**Issue #5 — UX**: mejoras de interfaz: etiquetas de rentabilidad con texto completo, sección de detalles 2×1 por transacción, totales de operación para escenarios con múltiples unidades, frase "Por cada $100 cobrados" correcta para 2×1. No depende de Bedrock ni del backend.

**Issue #6 — Integración Bedrock**: flujo de lenguaje natural completo vía `POST /api/query/interpret`. Incluye: interpretación de la cantidad en la consulta, renderizado de totales desde el flujo NL, omisión de doble llamada a Bedrock cuando el handler ya devuelve `result + explanation`. La integración está implementada; la verificación de extremo a extremo está bloqueada por el límite de cuota de Bedrock.

---

Para el guion de demo paso a paso con cifras exactas, ver [DEMO.md](DEMO.md).
