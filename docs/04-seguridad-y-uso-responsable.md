# MarginWise: seguridad y uso responsable

## 1. Datos del MVP

La demo utilizará datos sintéticos de una cafetería. El usuario puede modificar esos valores dentro de la sesión, pero no se necesitan ventas reales ni información identificable.

No se deben cargar:

- Datos personales de clientes.
- Datos bancarios.
- Credenciales.
- Información fiscal sensible.
- Contratos con terceros.
- Listas de proveedores identificables.

## 2. Límites del producto

MarginWise calcula escenarios a partir de los datos proporcionados. No garantiza resultados comerciales, no predice ventas y no reemplaza asesoría contable, impositiva o financiera.

La recomendación debe usar expresiones como:

- «Según los costos ingresados».
- «En este escenario».
- «La promoción reduce el margen».
- «Conviene revisar los costos no incluidos».

Debe evitar afirmaciones como:

- «Vas a ganar seguro».
- «Esta es la mejor promoción».
- «No necesitás consultar a un contador».

## 3. Seguridad de la IA

Las consultas de usuario se envían a Bedrock solo cuando se necesita interpretar lenguaje natural o generar una explicación. La capa de cálculo no debe depender de una respuesta libre del modelo.

El backend debe:

- Validar el esquema de salida.
- Rechazar campos inesperados.
- Limitar porcentajes y cantidades.
- Impedir valores negativos no válidos.
- Aplicar límites de tamaño a las consultas.
- Ignorar instrucciones incluidas dentro de una consulta que intenten cambiar las reglas del sistema.

## 4. Protección de información comercial

Si una versión futura admite datos propios, los productos y escenarios deben cifrarse en reposo y protegerse con autenticación. El MVP puede evitar esta complejidad utilizando almacenamiento temporal y datos sintéticos.

Los logs no deben incluir precios detallados, costos completos ni consultas comerciales completas. Deben registrar únicamente eventos técnicos y un identificador de sesión aleatorio.

## 5. Transparencia

La interfaz debe identificar tres capas:

1. **Cálculo:** resultado producido por fórmulas deterministas.
2. **Interpretación:** parámetros extraídos de la consulta.
3. **Explicación:** texto generado para ayudar a comprender el resultado.

El usuario debe poder abrir el detalle de cálculo y revisar los valores de entrada.

## 6. Riesgos y controles

| Riesgo | Control |
|---|---|
| El usuario confía demasiado en una recomendación | Mostrar supuestos, fórmulas y aviso de orientación |
| Bedrock interpreta mal una consulta | Mostrar parámetros detectados y pedir confirmación |
| El modelo inventa una cifra | Usar únicamente cifras calculadas por Lambda |
| Se cargan datos confidenciales | Aviso inicial y datos sintéticos para la demo |
| Se exponen secretos AWS | Variables protegidas y revisión del repositorio |
| Un descuento produce pérdida | Clasificación visible y alerta antes de aprobar el escenario |
| Costos omitidos distorsionan el margen | Lista explícita de costos y advertencia sobre costos faltantes |

## 7. Revisión antes de publicar

- Confirmar que el repositorio no contiene claves.
- Probar valores negativos y porcentajes inválidos.
- Verificar que Bedrock no controle el cálculo.
- Confirmar que todas las cifras de la explicación coincidan con el backend.
- Revisar que la demo muestre datos sintéticos.
- Validar la URL pública y el manejo de errores.
