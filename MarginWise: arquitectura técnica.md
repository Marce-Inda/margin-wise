# MarginWise: arquitectura técnica

## 1. Principio central

MarginWise separa la interpretación del lenguaje de los cálculos de negocio.

- Bedrock entiende la intención del usuario y explica el resultado.
- Lambda valida parámetros y ejecuta fórmulas deterministas.
- El frontend presenta cifras, alertas y comparaciones.

La IA nunca debe decidir el resultado numérico ni ejecutar una acción externa.

## 2. Arquitectura propuesta

```text
Usuario
  |
  v
Frontend web accesible
  |  HTTPS
  v
API Gateway
  |
  v
AWS Lambda
  |\
  | \--> Motor determinista de precios y márgenes
  |
  +----> Amazon Bedrock: intención y explicación
  |
  +----> DynamoDB: productos y escenarios de prueba
  |
  v
Respuesta estructurada
  |
  v
Gráficos, tabla comparativa y recomendación
```

## 3. Servicios AWS

### Hosting

El frontend puede desplegarse con AWS Amplify Hosting. También puede alojarse en Amazon S3 detrás de CloudFront.

### Amazon API Gateway

API Gateway expone endpoints HTTPS para productos, simulaciones y consultas en lenguaje natural.

### AWS Lambda

Lambda contiene el motor de cálculo y la validación de entradas. Las funciones deben ser pequeñas y separadas por responsabilidad.

Funciones sugeridas:

- `listProducts`.
- `createProduct`.
- `calculateMargin`.
- `simulatePromotion`.
- `interpretScenario`.
- `explainResult`.

### Amazon Bedrock

Bedrock puede cumplir dos funciones:

1. Convertir una consulta abierta en parámetros estructurados.
2. Explicar un resultado calculado por Lambda.

La salida debe ajustarse a un esquema JSON. El backend debe rechazar parámetros desconocidos, valores negativos o porcentajes fuera de rango.

### Amazon DynamoDB

DynamoDB puede guardar productos, preferencias de la demo y escenarios. El MVP puede usar datos sintéticos precargados para reducir la configuración.

### Amazon CloudWatch

CloudWatch debe registrar tiempos, errores y contadores de uso. No debe registrar la consulta completa si contiene información comercial sensible.

## 4. Flujo de una consulta

1. El usuario escribe una pregunta.
2. El frontend la envía a API Gateway.
3. Lambda solicita a Bedrock una interpretación estructurada.
4. Lambda valida el producto, descuento, comisión y tipo de promoción.
5. El motor determinista calcula el escenario.
6. Lambda clasifica el resultado según umbrales configurables.
7. Opcionalmente, Bedrock genera una explicación usando únicamente el resultado calculado.
8. El frontend muestra cifras, fórmula, alerta y recomendación.

## 5. Esquema de interpretación

```json
{
  "intent": "simulate_discount",
  "productId": "cafe_mediano",
  "discountPercent": 20,
  "commissionPercent": null,
  "targetMarginPercent": null,
  "quantity": 1,
  "confidence": 0.94
}
```

El modelo no debe devolver el margen final. Ese valor debe ser calculado por Lambda.

## 6. Contrato de resultado

```json
{
  "base": {
    "price": 2500,
    "cost": 1350,
    "profit": 1150,
    "marginPercent": 46
  },
  "scenario": {
    "price": 2000,
    "cost": 1350,
    "profit": 650,
    "marginPercent": 32.5
  },
  "classification": "profitable_reduced_margin",
  "delta": {
    "profitPerUnit": -500,
    "marginPoints": -13.5
  },
  "formulaVersion": "1.0"
}
```

## 7. Fórmulas principales

```text
costo_base = insumos + empaque + costo_operativo
comisión = precio_escenario * comisión_porcentual + comisión_fija
costo_total = costo_base + comisión
ganancia = ingreso - costo_total
margen = ganancia / ingreso * 100
```

Para una promoción 2x1:

```text
ingreso_operación = precio_unitario
costo_operación = costo_unitario * 2
ganancia_operación = ingreso_operación - costo_operación
margen_operación = ganancia_operación / ingreso_operación * 100
```

La implementación debe definir cómo se aplican las comisiones y documentarlo en el resultado.

## 8. Permisos y despliegue

El despliegue debe utilizar roles IAM con privilegios mínimos. El frontend no debe contener credenciales. Las variables de entorno deben configurarse en el servicio de despliegue.

El repositorio debe documentar la creación de recursos, las variables requeridas, el endpoint público y la carga de datos sintéticos.
