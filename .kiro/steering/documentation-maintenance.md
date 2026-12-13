# Documentation Maintenance

## Principio

La documentación debe reflejar el comportamiento real del código, no el comportamiento deseado ni el planeado. Cuando termina una tarea funcional o técnica, se revisa si los documentos afectados quedaron desactualizados. Solo se actualizan los que cambiaron; no se tocan los demás.

## Estado del contenido

Toda afirmación documentada debe clasificarse según su estado real:

- **Implementado** — el código existe, fue ejecutado y los tests pasaron.
- **Parcial** — existe código pero la funcionalidad no está completa o no fue verificada de extremo a extremo.
- **Planeado** — aparece en un spec o issue pero no hay código aún.
- **No verificado** — hay código pero no se ejecutaron pruebas que lo confirmen.

No se puede documentar algo como "Implementado" si no fue ejecutado. No se puede documentar algo como "verificado" si no se corrieron las pruebas.

## Qué no hacer

- No inventar funcionalidades, pruebas, resultados ni integraciones.
- No mover ni renombrar archivos existentes por razones documentales.
- No cambiar rutas API para que coincidan con la documentación — la documentación se adapta al código, no al revés.
- No cambiar contratos JSON, variables de entorno ni infraestructura sin una solicitud explícita.
- No afirmar que Bedrock está funcionando si no fue verificado en el entorno desplegado.
- No afirmar que una prueba pasó si no fue ejecutada en esta sesión o en el CI más reciente.

## Cuándo actualizar cada documento

### `.kiro/steering/product.md`
Solo si cambia el problema que resuelve el producto, el usuario objetivo, el alcance del MVP, la propuesta de valor o las funcionalidades principales que definen el producto.

### `.kiro/steering/tech.md`
Solo si cambia el stack tecnológico, el runtime, las dependencias principales, los servicios AWS utilizados, la estrategia de despliegue o los modelos de Bedrock configurados.

### `.kiro/steering/structure.md`
Solo si cambia la estructura de carpetas, la ubicación de archivos clave, las responsabilidades de los módulos o la arquitectura de la aplicación.

### `README.md`
Si cambia la funcionalidad visible para el usuario, los pasos de instalación, la demo, la arquitectura general o el estado del proyecto (modo manual vs. modo AWS, servicios activos).

### `docs/`
Si cambia el comportamiento de las APIs, los contratos request/response, las medidas de seguridad, los resultados de pruebas, los costos estimados o el roadmap. Actualizar solo el archivo específico afectado, no todo el directorio.

### `demo/` (cuando exista)
Si cambia el flujo de demostración, los productos de ejemplo, las cifras esperadas o las instrucciones de presentación.

## Procedimiento mínimo al finalizar una tarea

1. Ejecutar `git diff` para identificar los archivos modificados.
2. Para cada archivo modificado, determinar si afecta algún documento.
3. Si el spec tiene tareas pendientes: solo hacer una revisión breve. Evitar cambios documentales mientras el trabajo esté en curso.
4. Si todas las tareas del spec están completas: hacer la revisión documental final.
5. Actualizar únicamente los documentos afectados.
6. Verificar que los enlaces internos de los documentos actualizados sigan siendo válidos.
7. Volver a ejecutar `git diff` antes de considerar el trabajo terminado.

## Qué revisar en cada actualización

- Rutas del frontend y rutas declaradas en `backend/template.yaml`.
- Contratos request/response (productIds, quantities, discountPercent, etc.).
- CORS: orígenes permitidos, métodos y headers.
- Fórmulas de `engine.bundle.js`, `backend/src/lib/pricingEngine.js` y `backend/src/lib/formulas.js`.
- Integración con Bedrock: estado real (planeado, parcial, verificado).
- Estado del fallback local (ManualClient / engine.bundle.js).
- Pruebas realmente ejecutadas y su cobertura.
- Diferencias entre la aplicación publicada (Amplify) y el código del repositorio.
