# MarginWise: requisitos funcionales

## 1. Modelo de datos mínimo

Cada producto debe incluir:

- Nombre.
- Precio actual.
- Costo de insumos o compra.
- Costo de empaque.
- Costo operativo asignado.
- Comisión porcentual.
- Comisión fija.

La aplicación debe permitir ingresar los valores en la moneda definida por la demo. El MVP puede utilizar pesos argentinos y mostrar la moneda de forma explícita.

## 2. Requisitos funcionales

### RF-01. Carga de productos

El usuario debe poder seleccionar productos precargados y agregar productos de prueba.

**Aceptación:** el producto aparece en el listado con su precio, costo total y margen actual.

### RF-02. Cálculo de costo total

El backend debe calcular el costo total por unidad con una fórmula determinista:

```text
costo_total = costo_insumos + costo_empaque + costo_operativo + comisión_fija
```

La comisión porcentual se aplica sobre el precio de venta y se calcula por separado.

**Aceptación:** el mismo conjunto de datos produce siempre el mismo resultado.

### RF-03. Cálculo de margen actual

El sistema debe calcular:

```text
comisión_porcentual = precio * comisión_porcentual
costo_total_con_comisión = costo_base + comisión_porcentual + comisión_fija
ganancia = precio - costo_total_con_comisión
margen = ganancia / precio * 100
```

**Aceptación:** la interfaz muestra precio, costo, ganancia y margen con dos decimales.

### RF-04. Interpretación de escenarios

El usuario debe poder escribir consultas como:

- «¿Qué pasa si hago 20 % de descuento los martes?»
- «¿Qué precio necesito para ganar un 40 % de margen?»
- «¿Me conviene un 2x1 o un 15 % de descuento?»
- «¿Qué pasa si la comisión sube al 12 %?»

Bedrock debe convertir la consulta en un objeto estructurado validable.

**Aceptación:** si falta el producto o un parámetro esencial, la aplicación solicita una aclaración.

### RF-05. Simulación de descuento

La aplicación debe calcular el nuevo precio, costo, ganancia y margen después de aplicar un descuento.

**Aceptación:** el resultado compara el escenario con el precio actual y muestra el cambio de ganancia por unidad.

### RF-06. Simulación de promociones

El MVP debe soportar 2x1 y combo de productos. La lógica debe definir la cantidad de unidades entregadas, el ingreso total y el costo total.

**Aceptación:** el sistema calcula la ganancia por operación completa y la ganancia promedio por unidad.

### RF-07. Precio mínimo objetivo

El usuario debe poder indicar un margen objetivo. El sistema calcula el precio mínimo necesario para alcanzarlo con los costos y comisiones actuales.

**Aceptación:** la fórmula utilizada se puede inspeccionar en la respuesta técnica o en una sección de detalle.

### RF-08. Alertas de rentabilidad

La aplicación debe clasificar un escenario como:

- Rentable.
- Rentable con margen reducido.
- No rentable.

Los umbrales deben ser configurables y no deben ser generados por el modelo.

### RF-09. Comparación de escenarios

El usuario debe poder comparar el precio actual con una o dos alternativas.

**Aceptación:** la comparación muestra ingreso, costo, ganancia, margen y variación frente al escenario base.

### RF-10. Explicación en lenguaje claro

Bedrock debe explicar el resultado sin modificar las cifras calculadas por el backend.

**Aceptación:** la explicación incluye los valores calculados y una recomendación vinculada a esos valores.

## 3. Requisitos no funcionales

### RNF-01. Exactitud

Los cálculos deben ejecutarse en código determinista. El modelo no debe realizar aritmética financiera crítica.

### RNF-02. Trazabilidad

Cada resultado debe permitir ver los datos de entrada, la fórmula aplicada y el resultado.

### RNF-03. Rendimiento

La pantalla inicial y los cálculos deterministas deben responder rápidamente. Las llamadas a Bedrock deben mostrar un estado de carga.

### RNF-04. Resiliencia

Si Bedrock no responde, el usuario debe poder utilizar el simulador mediante formularios y botones.

### RNF-05. Transparencia

La aplicación debe distinguir entre cálculo exacto, interpretación de lenguaje natural y recomendación generada.

### RNF-06. Accesibilidad

La interfaz debe utilizar etiquetas claras, contraste suficiente, foco visible y controles navegables con teclado.

## 4. Priorización

| Funcionalidad | Prioridad | Motivo |
|---|---:|---|
| Cálculo exacto de margen | Alta | Es el núcleo de confianza |
| Simulación de descuento | Alta | Es la demo más clara |
| Entrada por lenguaje natural | Alta | Muestra el valor de Bedrock |
| Comparación de escenarios | Alta | Convierte el cálculo en decisión |
| Precio mínimo objetivo | Media-alta | Entrega una recomendación accionable |
| Promoción 2x1 | Media | Aumenta el impacto de la demo |
| Importación de CSV | Baja | Se reserva para una iteración posterior |
| Historial de escenarios | Baja | No es necesario para el MVP |
