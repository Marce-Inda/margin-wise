# MarginWise

MarginWise es un simulador de precios y promociones para pequeños negocios. Permite cargar productos, costos y comisiones, probar escenarios en lenguaje natural y entender si una promoción mantiene la rentabilidad.

El MVP se enfocará en una cafetería con datos sintéticos y tres productos de ejemplo.

## Documentación

- [Visión y alcance](docs/01-vision-y-alcance.md)
- [Requisitos funcionales](docs/02-requisitos-funcionales.md)
- [Arquitectura técnica](docs/03-arquitectura-tecnica.md)
- [Seguridad y uso responsable](docs/04-seguridad-y-uso-responsable.md)
- [Demo y plan de implementación](docs/05-demo-y-plan-de-implementacion.md)

## Decisiones principales

- Lambda ejecuta todos los cálculos financieros deterministas.
- Bedrock interpreta preguntas en lenguaje natural y explica resultados.
- La IA no inventa precios ni realiza cálculos críticos.
- El MVP usa datos sintéticos y no requiere información confidencial.
- La aplicación ayuda a evaluar escenarios; no reemplaza asesoría contable o financiera.
