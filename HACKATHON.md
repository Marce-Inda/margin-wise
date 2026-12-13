# MarginWise — Hackatón

## El problema

Los pequeños negocios pierden dinero en promociones porque no pueden calcular el impacto real antes de publicarlas. Una cafetería puede ofrecer un 2×1 pensando que atrae más clientes, sin saber que por cada dos cafés que entrega cobra el precio de uno y gasta el costo de dos — y termina perdiendo plata en cada venta. MarginWise permite simular cualquier promoción — descuento porcentual, 2×1, combo, margen objetivo — con cálculos exactos y verificables antes de lanzarla.

## Enfoque técnico

La decisión de arquitectura central es separar el cálculo de la interpretación. El motor de precios (`pricingEngine.js`, `formulas.js`) ejecuta fórmulas deterministas: dado el mismo producto y el mismo descuento, siempre devuelve el mismo resultado. Amazon Bedrock (Claude) solo se usa para dos cosas: interpretar la pregunta del usuario en lenguaje natural y generar la explicación en texto simple. El modelo de IA nunca calcula un margen — recibe el resultado calculado por Lambda y lo explica. Esto garantiza que las cifras sean verificables y que el comportamiento de la app no dependa de la disponibilidad de Bedrock.

## Qué se construyó y verificó

- **Motor local en el navegador** (`engine.bundle.js` + `ManualClient`): las mismas fórmulas del backend empaquetadas para correr sin servidor. Permite usar la app desde Amplify sin ninguna configuración AWS.
- **Simulaciones completas**: descuento porcentual, 2×1, combo de productos, calculadora de margen objetivo.
- **Mejoras de UI**: etiquetas de rentabilidad con texto completo, frase "Por cada $100 cobrados, ganás/perdés $X", sección de detalles 2×1 por transacción, totales de operación para escenarios con múltiples unidades.
- **Fallback 503**: en Modo AWS, si el backend no responde, la app activa `ManualClient` automáticamente y muestra un aviso. El usuario no ve un error — ve el resultado calculado localmente.
- **884 tests de backend** pasando (unitarios e integración).
- **168 tests de frontend** pasando.
- **Interfaz accesible** WCAG 2.1 AA: navegación por teclado, regiones `aria-live`, contraste ≥ 4.5:1, indicadores de foco visibles.

## Tabla de capacidades

| Capacidad | Estado | Notas |
|-----------|--------|-------|
| Cálculo de margen | Implementado | 884 tests backend, 168 tests frontend |
| Simulación de descuento (%) | Implementado | Incluyendo guard de 100 % |
| Simulación 2×1 | Implementado | Con detalle por transacción y totales |
| Simulación combo | Implementado | Múltiples productos y cantidades |
| Calculadora de margen objetivo | Implementado | Fórmula inversa verificada |
| Totales por cantidad de unidades | Implementado | Aplica a todos los tipos de escenario |
| Fallback 503 a ManualClient | Implementado | Verificado en tests de integración |
| Interfaz accesible WCAG 2.1 AA | Implementado | Reporte en `docs/accessibility-test-report.md` |
| Consultas en lenguaje natural (Bedrock) | No verificado | Requiere despliegue AWS con acceso a Bedrock habilitado |
| Explicación en texto simple (Bedrock) | No verificado | Requiere despliegue AWS con acceso a Bedrock habilitado |
| Catálogo en DynamoDB | No verificado | Requiere despliegue AWS; en Modo Manual usa `products.json` local |

## Qué falta para el modo AWS completo

1. Habilitar acceso al modelo Claude en Amazon Bedrock (consola AWS → Model access).
2. Desplegar el backend con `sam deploy` y cargar el catálogo con `scripts/load-test-data.sh`.
3. Configurar `FRONTEND_URL` en `template.yaml` para habilitar CORS.
4. Verificar una consulta real desde Amplify pasando por API Gateway, Lambda y Bedrock.

Mientras ese despliegue no esté verificado, Bedrock y DynamoDB se listan como "No verificado" en la tabla de arriba.

---

Para el guion de demo paso a paso con cifras exactas, ver [DEMO.md](DEMO.md).
