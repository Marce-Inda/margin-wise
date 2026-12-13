# MarginWise — Hallazgos UX (issue 5)

**Fecha:** 2025-07-14  
**Alcance:** Revisión estática del código. Sin pruebas con usuarios reales.  
**Línea base:** Issues 1–4 ya resueltos (motor de cálculo, contraste, accesibilidad, reportes de test).  
**Nota:** El error de cantidad en el 2×1 está siendo corregido por otra persona; este documento no lo toca.

---

## Separación de lo comprobado y lo que requiere prueba manual

Este documento distingue entre dos categorías:

- **Verificado en código:** se puede confirmar leyendo el HTML, CSS o JS sin abrir el navegador.
- **Requiere prueba manual:** solo se puede confirmar usando la aplicación real o un lector de pantalla.

---

## 1. Qué cubre ya la versión actual

### Verificado en código

**Cantidad de unidades**  
Todos los escenarios tienen un campo de cantidad:
- Descuento: `input-cantidad-discount` (mínimo 1, paso 1)
- 2×1: `input-cantidad-2x1` (mínimo 2, paso 2 — pendiente corrección del error)
- Combo: `input-cantidad-combo` (mínimo 1, paso 1)
- Margen objetivo: `input-cantidad-target-margin` (mínimo 1, paso 1)

La sección `section-operacion-completa` aparece solo cuando la cantidad es mayor que 1 y muestra total de ingresos, costos y ganancia/pérdida, más la diferencia respecto al escenario base.

**Frase "de cada $100"**  
La función `renderRentabilityLabels()` en `ui.js` produce frases como:
> "Por cada $100 cobrados, ganás $XX.XX."  
> "Por cada $100 cobrados, perdés $XX.XX."  
> "Por cada $100 cobrados, el negocio está en equilibrio."

La frase se calcula como `|ganancia / precio × 100|`, redondeada a 2 decimales, y se escribe en `#per-hundred-phrase`.

**Detalle del 2×1**  
La sección `section-2x1-details` aparece solo cuando `additionalContext.promotionType === '2x1'` y muestra en una lista de definición:
- Ingreso por promoción
- Costo por promoción
- Ganancia/pérdida por promoción
- Margen por promoción
- Ganancia/pérdida promedio por unidad entregada (calculada como `operationProfit / 2`)

También hay un aviso de texto visible antes del campo de cantidad:
> "En la promoción 2×1, el cliente paga por 1 unidad pero recibe 2. El cálculo mostrará la ganancia y el margen por transacción."

---

## 2. Flujo guiado y tabla de comparación antes/después

### Verificado en código

**Estructura del flujo**  
La página tiene tres pasos numerados: (1) elegir producto, (2) describir escenario, (3) ver resultados. El número del paso aparece en un círculo azul junto al título de cada sección. Las secciones están en ese orden en el DOM.

**Modo manual vs. modo natural**  
Cuando el backend no está disponible, `_applyModeUI()` oculta el formulario de lenguaje natural y muestra el formulario manual con un aviso. El flujo de tres pasos se mantiene igual en ambos modos.

**Diferencia entre los tres conceptos numéricos**  
La tabla de comparación tiene cuatro filas: Precio de venta, Costo total, Ganancia por unidad y Margen (%). La columna "Escenario" muestra el valor del escenario simulado; la columna "Base" muestra el precio actual sin modificar; la columna "Diferencia" muestra el delta con prefijo `+` o `−`.

Los tarjetas de resumen (encima de la tabla) muestran el precio, costo, ganancia y margen del escenario. La etiqueta dice "Ganancia por unidad", no "ganancia total".

La sección `section-operacion-completa` (totales) aparece por separado, solo cuando hay más de una unidad.

La sección `section-2x1-details` muestra los totales por promoción (dos unidades = una operación).

**Separación de conceptos en el código:**

| Concepto | Dónde aparece | Etiqueta visible |
|---|---|---|
| Ganancia por unidad | Tarjeta de resumen + tabla fila 3 | "Ganancia por unidad" |
| Resultado por promoción 2×1 | `section-2x1-details` | "Ganancia/pérdida por promoción" |
| Totales de la operación (varias unidades) | `section-operacion-completa` | "Total ganancia/pérdida" |

**Frase de interpretación**  
La frase "de cada $100" y la etiqueta de clasificación ("Rentable desde 40 %", etc.) se escriben entre el badge y la tabla, antes de que el usuario llegue a los números.

### Requiere prueba manual

- Comprobar que un usuario sin conocimiento previo entiende qué es "ganancia por unidad" frente a "total ganancia/pérdida" sin ayuda. Los rótulos son correctos en el código, pero la separación visual entre las tres secciones (resumen, 2×1 y totales) no se puede evaluar sin ver la página renderizada.
- Comprobar que el aviso del 2×1 ("el cliente paga 1 y recibe 2") se lee antes de ingresar la cantidad, es decir, que no queda oculto o por debajo del campo.

---

## 3. Navegación, contraste, etiquetas, modo manual y diseño en móvil

### Verificado en código

**Navegación por teclado**  
El orden de tabulación es: skip link → radios de producto → campo de consulta (o campos manuales) → botón enviar → (resultados, con foco programático al llegar). No hay valores positivos de `tabindex`. El área de scroll de la tabla tiene `tabindex="0"`. Los formularios son elementos `<form>` nativos con `<button type="submit">`, por lo que Enter funciona sin código adicional.

**Contraste**  
Los tres fallos detectados en issues anteriores ya están corregidos (ver `accessibility-test-report.md` §4): texto de error, texto delta positivo y texto del tagline del header. Todos los pares de color usados tienen ratio ≥ 4.5:1 para texto normal y ≥ 3:1 para elementos no textuales.

**Etiquetas independientes del color**  
El badge de clasificación usa icono + texto ("✓ Rentable", "⚠ Margen reducido", "✗ No rentable") y un `aria-label` en el contenedor. Los deltas de la tabla usan prefijo `+` o `−` además del color. Las filas de error tienen borde izquierdo además del color rojo. No hay información que dependa únicamente del color.

**Modo manual**  
Cuando el backend no responde, `showFormFallback()` oculta el formulario de lenguaje natural y muestra el aviso + formulario manual. El estado se anuncia por la región `aria-live="polite"`. El formulario manual tiene cuatro tipos de escenario con sus campos propios, visibles condicionalmente según el radio seleccionado.

**Diseño en móvil**  
El CSS usa `mobile-first` con breakpoints en 768 px y 1024 px. El tamaño base de los inputs tiene `font-size: max(16px, ...)` para evitar el zoom automático en iOS Safari. Los botones tienen `min-height: 44px` (token `--touch-target-min`). La tabla de comparación está dentro de un contenedor con `overflow-x: auto` y `tabindex="0"` para ser desplazable por teclado en pantallas pequeñas.

**Problema detectado en código — badge sin color en tiempo de ejecución**  
Los selectores CSS del badge usan las clases `.profitable`, `.profitable_reduced_margin` y `.unprofitable`, pero `ui.js` aplica `badge--profitable`, `badge--reduced-margin` y `badge--unprofitable` (notación BEM). Resultado: los colores de fondo del badge (verde/ámbar/rojo) no se renderizan; solo queda el texto. El texto y el icono sí son correctos, así que la información llega, pero sin la indicación visual de color. Este hallazgo ya aparece como "Issue 2" en `frontend/accessibility-report.md`.

### Requiere prueba manual

- Verificar con teclado real que el foco programático al llegar a los resultados (después de enviar el formulario) se anuncia correctamente en NVDA o VoiceOver.
- Verificar que en pantallas de 320–375 px la tabla de comparación es desplazable y el texto no queda cortado.
- Verificar que los campos condicionales del formulario manual (que aparecen al cambiar el tipo de escenario) reciben foco o alguna señal visual clara de que el contenido cambió.

---

## 4. Mejoras para antes de la entrega (máximo 3, bajo riesgo)

### Mejora 1 — Corregir los nombres de clase del badge ✅ Aplicada

**Problema:** Los colores del badge no se aplicaban porque los nombres de clase no coincidían entre CSS y JS.  
**Cambio aplicado en `frontend/src/css/main.css`:**
- Renombrados los tres selectores a `.badge--profitable`, `.badge--reduced-margin` y `.badge--unprofitable` para coincidir con lo que aplica `ui.js`.
- Eliminadas las reglas `::before` de los tres casos: `ui.js` ya inyecta el icono en un `<span class="badge-icon" aria-hidden="true">`, así que el pseudo-elemento era duplicado.

---

### Mejora 2 — Texto introductorio en la sección del 2×1 (pendiente)

**Problema:** `section-2x1-details` no explica que sus números corresponden a dos unidades entregadas con un solo cobro. Un usuario puede confundirlo con la fila "Ganancia por unidad" de la tabla.  
**Cambio propuesto:** Agregar una línea de `<p class="help-text">` justo debajo del `<h3 id="heading-2x1">` en `index.html`.

---

### Mejora 3 — Activar `data-focus-keyboard` desde JS (pendiente)

**Problema:** `accessibility.css` define el selector `[data-focus-keyboard] *:focus` como fallback para navegadores sin `:focus-visible`, pero ese atributo nunca se establece. El fallback nunca se activa.  
**Cambio propuesto:** Agregar un listener de `keydown`/`mousedown` en `accessibility.js` que ponga o quite el atributo en `document.documentElement`.

---

## 5. Tareas para después de la entrega

Estas mejoras son válidas pero no urgentes para el MVP:

- **Cambiar las tarjetas de resumen de `<div>` a `<dl>`** para que los lectores de pantalla anuncien la relación etiqueta/valor de forma estructurada. Es una mejora semántica, no un fallo de accesibilidad.
- **Quitar `role="status"` del spinner** para evitar doble anuncio en algunos lectores de pantalla. El anuncio ya lo hace `#status-announcer`.
- **Limpiar `aria-hidden: true` del CSS** del `::before` del badge (no tiene efecto como propiedad CSS; es una línea inútil).
- **Revisar el etiquetado de la sección `section-operacion-completa`** para indicar explícitamente que los totales corresponden a la cantidad de unidades ingresada, por ejemplo: "Operación completa (4 unidades)".
- **Prueba con usuario real** del flujo completo: seleccionar producto → escribir consulta o usar formulario manual → leer resultado. El objetivo es confirmar si la separación entre "ganancia por unidad", "por promoción" y "totales" resulta clara sin instrucciones adicionales.

---

## Resumen ejecutivo

| Punto | Estado |
|---|---|
| Frase "de cada $100" | ✅ Implementada |
| Campo de cantidad en todos los escenarios | ✅ Implementado |
| Detalle del 2×1 (ingreso, costo, ganancia, margen por operación) | ✅ Implementado |
| Aviso explicativo del 2×1 | ✅ Implementado |
| Separación entre ganancia por unidad / por promoción / totales | ✅ Separada en secciones distintas con rótulos propios |
| Contraste de texto | ✅ Corregido (issues 1–4) |
| Etiquetas sin dependencia exclusiva del color | ✅ Icono + texto + forma |
| Navegación por teclado | ✅ Estructura correcta en código |
| Modo manual | ✅ Funciona con y sin backend |
| Diseño responsivo | ✅ Mobile-first, 44px mínimo, tabla con scroll |
| Colores del badge de clasificación | ✅ Corregido (mejora 1 aplicada) |
| Fallback `:focus-visible` antiguo | ⚠ Nunca se activa (mejora 3 pendiente) |
| Comprensión real del usuario sobre los tres conceptos numéricos | ⏳ Requiere prueba manual |

---

*Revisión estática sin pruebas con usuarios. Para producción, complementar con una sesión de prueba en dispositivo real y un lector de pantalla (NVDA/Firefox o VoiceOver/Safari).*
