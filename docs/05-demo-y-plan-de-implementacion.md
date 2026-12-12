# MarginWise: demo y plan de implementación

## 1. Historia de la demo

Una cafetería vende un café mediano a $2.500. Su costo total antes de comisiones es de $1.350. La dueña quiere hacer una promoción del 20 % los martes, pero no sabe si seguirá ganando dinero.

La aplicación debe responder con cifras exactas y una explicación simple.

## 2. Guion de tres minutos

### Apertura

«Un pequeño negocio puede vender más con una promoción y, aun así, ganar menos. MarginWise permite probar la promoción antes de publicarla.»

### Escenario base

1. Abrir la aplicación con tres productos de ejemplo.
2. Seleccionar el café mediano.
3. Mostrar precio, costo, ganancia y margen actuales.
4. Abrir el detalle de la fórmula.

### Consulta en lenguaje natural

Escribir:

> «¿Qué pasa si hago 20 % de descuento los martes?»

Mostrar:

- El modelo identifica el producto y el descuento.
- Lambda calcula el escenario.
- La interfaz compara antes y después.
- Bedrock explica el resultado.

### Escenario con costo adicional

Escribir:

> «¿Qué pasa si además pago una comisión del 12 % por venta?»

Mostrar una alerta si el margen queda por debajo del umbral definido.

### Recomendación

Preguntar:

> «¿Qué precio necesito para conservar un margen del 40 %?»

Mostrar el precio mínimo calculado y la fórmula.

### Cierre

«La IA entiende la pregunta y explica el resultado. Las matemáticas las ejecuta un servicio determinista. Así el dueño del negocio puede experimentar sin confiar en una cifra inventada por un modelo.»

## 3. Plan de implementación

### Fase 1: motor de cálculo

- Definir el modelo de producto.
- Implementar fórmulas.
- Crear pruebas unitarias.
- Probar descuentos, comisiones, 2x1 y margen objetivo.

### Fase 2: interfaz

- Crear formulario de productos.
- Crear tarjeta de escenario base.
- Crear formulario de simulación.
- Crear comparación antes y después.
- Mostrar fórmulas y supuestos.

### Fase 3: lenguaje natural

- Definir el esquema JSON de intención.
- Crear ejemplos de consultas.
- Integrar Bedrock.
- Validar y confirmar los parámetros detectados.
- Crear explicaciones basadas en resultados calculados.

### Fase 4: AWS y publicación

- Desplegar el frontend.
- Publicar la API.
- Configurar Lambda y permisos IAM.
- Conectar DynamoDB si se requiere persistencia.
- Configurar CloudWatch.
- Verificar la URL pública.

### Fase 5: prueba final

- Probar números decimales.
- Probar descuento del 0 % y del 100 %.
- Probar comisiones altas.
- Probar escenarios no rentables.
- Probar preguntas incompletas.
- Confirmar que las cifras de la explicación coincidan con el cálculo.
- Ensayar la presentación con cronómetro.

## 4. Criterios de evaluación internos

| Área | Pregunta de control |
|---|---|
| Problema | ¿Se entiende la pérdida por promociones en menos de 30 segundos? |
| Usuario | ¿Un pequeño comerciante puede usarlo sin conocimientos técnicos? |
| Exactitud | ¿Las cifras salen de una función determinista? |
| IA | ¿Bedrock aporta interpretación y explicación sin inventar números? |
| AWS | ¿Se puede explicar el rol de cada servicio? |
| Experiencia | ¿La comparación muestra una decisión clara? |
| Seguridad | ¿La demo usa datos sintéticos y no expone secretos? |
| Impacto | ¿La herramienta ayuda a evitar decisiones que destruyen margen? |
| Presentación | ¿La demo muestra un antes, un escenario y una recomendación? |

## 5. Mensaje de presentación

> MarginWise ayuda a pequeños negocios a probar promociones antes de lanzarlas. El dueño puede preguntar en lenguaje natural qué ocurriría con un descuento, una comisión o un combo. Bedrock interpreta y explica la consulta, mientras Lambda calcula el margen con fórmulas exactas y transparentes.
