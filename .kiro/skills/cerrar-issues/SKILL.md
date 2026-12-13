---
name: cerrar-issues
description: >
  Verifica si una tarea o spec completado resuelve issues de GitHub,
  ejecuta las comprobaciones necesarias, hace commit y push si hay cambios
  pendientes, cierra las issues con el commit correcto y verifica que
  la asociación commit ↔ issue sea consistente.
---

# Skill: cerrar-issues

## Cuándo usar esta skill

Invocá esta skill cuando:

- Terminaste un spec o un bloque de tareas y querés verificar si hay issues que cerrar.
- Hiciste un commit manualmente y no estás segura si las issues quedaron bien referenciadas.
- Querés auditar que los commits existentes apunten a las issues correctas.
- El hook automático (`PostTaskExec`) no se disparó (por ejemplo, si ejecutaste la tarea fuera de un spec).

---

## Procedimiento

### 1. Leer el tasks.md del spec activo

Abrí el archivo `tasks.md` del spec relevante. Buscá:

- Menciones explícitas de issues: "Closes #N", "Resuelve #N", "issue #N".
- El encabezado del spec — a veces el spec entero está asociado a una issue.
- El campo `description` o `overview` al principio del archivo.

Si no hay un spec activo, preguntarle al usuario qué issue o bloque de trabajo quiere verificar.

### 2. Verificar que el trabajo esté completo

Contá tareas `[ ]` vs `[x]` en el `tasks.md`.

- **Si quedan tareas pendientes:** no cerrar issues. Reportar cuántas faltan y cuáles son.
- **Si todas están completas:** continuar.

### 3. Correr los tests

```bash
# Backend
cd backend && npm test

# Frontend
cd frontend && npm test -- --passWithNoTests
```

Registrar el resultado. No cerrar issues si los tests fallan.

### 4. Revisar git status

```bash
git status
git diff --stat
```

- Si hay archivos modificados sin commitear que pertenecen a la tarea: hacer commit (paso 5).
- Si ya está todo commiteado: ir al paso 6.

### 5. Hacer commit y push (si hay cambios pendientes)

Stagear solo los archivos relevantes a la tarea:

```bash
git add <archivos relacionados con la tarea>
```

Escribir el mensaje en este formato:

```
<Verbo imperativo> <descripción breve>

Closes #N — <qué resuelve>

- <detalle 1>
- <detalle 2>
```

Reglas del mensaje:
- `Closes #N` va en el **cuerpo**, no en el título (GitHub lo detecta igual y es más limpio).
- Si cierra múltiples issues, una línea `Closes #N` por cada una.
- El título describe el trabajo, no la issue.

```bash
git push origin main
```

Anotar el hash del commit resultante (`git log -1 --format='%h'`).

### 6. Verificar el estado de cada issue candidata

```bash
gh issue view <N> --json number,state,title
```

Para cada issue:
- **Abierta + trabajo completo** → cerrar con comentario (paso 7).
- **Ya cerrada** → agregar comentario con referencia al commit más reciente (paso 7).
- **Criterios no cubiertos** → no cerrar, reportar qué falta.

### 7. Cerrar o comentar las issues

**Cerrar una issue abierta:**

```bash
gh issue close <N> --comment "Resuelto en el commit <hash>.

- <ítem concreto 1>
- <ítem concreto 2>
- <ítem concreto 3>"
```

**Comentar en una issue ya cerrada:**

```bash
gh issue comment <N> --body "Implementado en el commit <hash>.

- <resumen de qué se hizo>"
```

El comentario debe incluir:
- Hash del commit.
- 2–4 ítems concretos de lo que se implementó.
- Qué criterios de aceptación cubre.

### 8. Verificar consistencia commit ↔ issue

```bash
git log --oneline -10
gh issue list --state all --json number,state,title,closedAt
```

Para cada issue cerrada, verificar:

1. El commit existe en `git log`.
2. El número de issue en el mensaje del commit coincide con la issue cerrada.
3. El commit que aparece referenciado en el comentario de la issue es el que contiene el trabajo real (no un commit anterior vacío).

Si encontrás un desajuste, reportarlo claramente:

```
⚠ Desajuste encontrado:
  - Issue #N cerrada con referencia a commit <hash-A>
  - Pero el trabajo real está en commit <hash-B>
  ¿Querés que agregue un comentario con la referencia correcta?
```

No corregir automáticamente — pedir confirmación.

### 9. Reportar el resultado

```
Issues cerradas en esta ejecución:
  - #N: <título> → commit <hash>

Issues ya cerradas (comentario agregado):
  - #N: <título> → commit <hash>

Issues no procesadas:
  - #N: <motivo — criterios pendientes / spec incompleto / tests fallando>

Commit realizado:
  <hash> — <mensaje>

Sin cambios pendientes: <si no hubo nada que commitear>
```

---

## Restricciones

- No cerrar una issue si quedan tareas `[ ]` en el spec.
- No cerrar una issue si sus criterios de aceptación no están cubiertos por el trabajo hecho.
- No hacer commit de archivos ajenos a la tarea completada.
- No modificar código fuente, rutas API, contratos JSON ni `backend/template.yaml`.
- No inventar que un test pasó si no fue ejecutado en esta sesión.
- Si `gh` no está disponible o no hay autenticación activa, reportarlo y detenerse.
- Si el repositorio remoto rechaza el push (conflicto de ramas), reportarlo y no forzar.

---

## Referencia de comandos

```bash
# Ver estado de issues
gh issue list --state all --json number,state,title

# Ver una issue específica
gh issue view <N> --json number,state,title,body

# Cerrar con comentario
gh issue close <N> --comment "mensaje"

# Solo comentar (issue ya cerrada)
gh issue comment <N> --body "mensaje"

# Último commit
git log -1 --format='%h %s'

# Ver qué cambió
git diff --stat
git status
```
