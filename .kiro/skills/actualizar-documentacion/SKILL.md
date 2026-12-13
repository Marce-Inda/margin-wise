---
name: actualizar-documentacion
description: >
  Revisa y actualiza la documentación de MarginWise después de cambios
  funcionales, técnicos, de infraestructura, despliegues, pull requests
  o finalización de specs. No modifica código ni infraestructura.
---

# Skill: actualizar-documentacion

## Cuándo usar esta skill

Invocá esta skill manualmente cuando:

- Terminaste un bloque de trabajo (tarea, PR, despliegue, spec completo).
- Alguien reportó que la documentación no coincide con el código.
- Vas a presentar el proyecto y querés asegurarte de que README, docs/ y steering files estén alineados con el estado real.
- Acabás de conectar o desconectar un servicio AWS (Bedrock, DynamoDB, API Gateway).

No la uses en medio de una tarea activa de spec — esperá a que el bloque de trabajo esté terminado.

---

## Procedimiento

### 1. Revisar qué cambió

```bash
git status
git diff HEAD
git diff HEAD~1 HEAD --name-only   # si ya hiciste commit
```

Anotá los archivos modificados. Clasificalos por área:

- **Frontend**: `frontend/src/js/`, `frontend/src/index.html`
- **Backend lib**: `backend/src/lib/`, `backend/src/handlers/`
- **Infraestructura**: `backend/template.yaml`, `scripts/`
- **Tests**: `frontend/tests/`, `backend/tests/`
- **Documentación**: `README.md`, `docs/`, `demo/`, `.kiro/steering/`

### 2. Identificar el cambio realizado

Formulá en una oración qué cambió funcionalmente. Ejemplos:

- "Se agregó ManualClient con cálculo en el navegador."
- "Se corrigió la ruta de calculateMargin a /api/scenarios/discount."
- "Se agregó validación de cantidad impar en 2x1."

### 3. Leer la documentación relacionada

Para cada área de cambio, abrí el documento correspondiente:

| Cambió | Leer |
|--------|------|
| Funcionalidad del producto | `README.md`, `.kiro/steering/product.md` |
| Stack o servicios AWS | `.kiro/steering/tech.md`, `docs/03-arquitectura-tecnica.md` |
| Estructura de carpetas o módulos | `.kiro/steering/structure.md` |
| APIs o contratos | `docs/03-arquitectura-tecnica.md`, `backend/template.yaml` |
| Seguridad | `docs/04-seguridad-y-uso-responsable.md` |
| Tests o resultados | `docs/e2e-test-report.md`, `docs/accessibility-test-report.md` |
| Demo o presentación | `docs/05-demo-y-plan-de-implementacion.md`, `demo/` |
| Despliegue | `docs/DEPLOYMENT.md`, `backend/README.md`, `frontend/README.md` |

### 4. Determinar qué documentos están afectados

Para cada documento leído, preguntá:

- ¿Alguna afirmación de este documento ya no es verdadera?
- ¿Falta mencionar algo que ahora existe en el código?
- ¿Hay rutas, nombres de funciones, campos JSON o comandos que cambiaron?

Si la respuesta a las tres preguntas es "no" → ese documento no necesita cambios.

### 5. Comparar documentación con código real

Verificá punto a punto:

**Rutas API**
```bash
grep -n "this._request" frontend/src/js/api.js
grep -n "Path:" backend/template.yaml
```
¿Coinciden las rutas del cliente con las del SAM template?

**Contratos request/response**
Buscá en `api.js` los campos que se envían en cada método. Comparalos con lo que documentan `docs/03-arquitectura-tecnica.md` y `tech.md`.

**Fórmulas**
```bash
# Fórmula del motor local
grep -n "function calculate\|function simulate\|function find" frontend/src/js/engine.bundle.js

# Fórmulas del backend
grep -n "function calculate\|function simulate\|function find" backend/src/lib/pricingEngine.js
grep -n "function simulate\|function find\|function apply" backend/src/lib/formulas.js
```
¿La documentación menciona las fórmulas correctas?

**CORS**
```bash
grep -n "AllowOrigin\|AllowMethods\|AllowHeaders\|FRONTEND_URL" backend/template.yaml
```
¿`docs/03-arquitectura-tecnica.md` refleja la configuración real?

**Bedrock**
```bash
grep -n "bedrockClient\|interpretScenario\|explainResult" frontend/src/js/app.js
```
¿La documentación dice que Bedrock está "verificado"? Solo es verdad si hay una prueba end-to-end exitosa en el entorno desplegado.

**Fallback local**
```bash
grep -n "_selectMode\|ManualClient\|activeClient" frontend/src/js/app.js
```
¿`README.md` y `tech.md` mencionan correctamente el modo manual operativo?

**Tests**
```bash
cd frontend && npm test -- --passWithNoTests
cd backend && npm test
```
¿Los resultados coinciden con lo que dicen los reportes en `docs/`?

### 6. Actualizar únicamente los documentos necesarios

Regla de oro: si no hay una afirmación falsa ni información faltante relevante, no toques el documento.

Cuando actualizás, usá el estado correcto:

- **Implementado** — código existe, tests pasaron.
- **Parcial** — código existe pero sin cobertura completa.
- **Planeado** — aparece en un spec o issue, sin código aún.
- **No verificado** — hay código pero sin prueba ejecutada.

### 7. Revisar README.md, docs/, demo/ y steering files

Recorrido rápido:

```
README.md              ← ¿Estado del proyecto, modo activo, quick start?
docs/01-vision...      ← ¿Cambió el problema o el usuario objetivo?
docs/02-requisitos...  ← ¿Cambió algún requisito funcional?
docs/03-arquitectura.. ← ¿Cambió la arquitectura, rutas o contratos?
docs/04-seguridad...   ← ¿Cambió alguna medida de seguridad?
docs/05-demo...        ← ¿Cambió el flujo de demo o las cifras esperadas?
docs/DEPLOYMENT.md     ← ¿Cambió el proceso de despliegue?
demo/                  ← (si existe) ¿Cambió el guion o las cifras?
.kiro/steering/product.md   ← ¿Cambió el producto?
.kiro/steering/tech.md      ← ¿Cambió el stack?
.kiro/steering/structure.md ← ¿Cambió la estructura?
```

### 8. Verificar rutas, contratos, fórmulas, CORS, Bedrock, fallback y tests

Completá la lista del paso 5 para cada área afectada. Si encontrás una inconsistencia técnica que no fue parte del cambio que iniciaste, documentala como ítem pendiente en el documento más cercano, pero no la corrijas.

### 9. Revisar enlaces internos

Para cada documento que modificaste:

```bash
grep -n "\[.*\](.*\.md)" <archivo>
```

Verificá que cada enlace interno apunte a un archivo que existe en la ruta indicada.

### 10. Ejecutar tests relacionados cuando estén disponibles

```bash
# Frontend
cd frontend && npm test -- --passWithNoTests

# Backend
cd backend && npm test
```

Si los tests fallan, no actualices la documentación diciendo que pasaron. Reportá el fallo primero.

### 11. Informar los archivos modificados y el motivo

Al terminar, listá:

```
Archivos modificados:
  - README.md: actualizado "Modo activo" porque ManualClient es operativo.
  - docs/03-arquitectura-tecnica.md: corregida ruta calculateMargin.
  
Sin cambios:
  - tech.md: el stack no cambió.
  - product.md: el problema y usuario objetivo no cambiaron.
  - structure.md: la estructura de carpetas no cambió.
```

---

## Restricciones

Estas restricciones aplican siempre, sin excepciones:

- No mover archivos.
- No renombrar archivos.
- No reorganizar carpetas.
- No modificar código fuente (`frontend/src/`, `backend/src/`).
- No cambiar rutas API.
- No cambiar contratos JSON.
- No cambiar variables de entorno ni `backend/template.yaml`.
- No inventar pruebas ni resultados.
- No marcar como "Implementado" algo que no fue verificado.
- No afirmar que Bedrock funciona sin evidencia de una prueba end-to-end.
- Mantener consistencia entre: frontend, backend, `engine.bundle.js`, SAM template y Bedrock.
- Diferenciar siempre entre modo local (ManualClient) y modo AWS (APIClient + Lambda).

---

## Referencia rápida de archivos del proyecto

```
frontend/src/js/api.js          — cliente HTTP, rutas reales
frontend/src/js/app.js          — orquestación, lógica de modo
frontend/src/js/manualClient.js — cliente local (sin backend)
frontend/src/js/engine.bundle.js — motor de cálculo en el navegador
backend/src/lib/pricingEngine.js — fórmulas deterministas
backend/src/lib/formulas.js      — escenarios (descuento, 2x1, combo)
backend/template.yaml            — infraestructura SAM (rutas, CORS, IAM)
.kiro/steering/                  — reglas activas para esta sesión
docs/                            — documentación técnica y de producto
```
