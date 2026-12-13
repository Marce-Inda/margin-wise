# MarginWise — Accessibility Audit Report

**Audit type:** Static code review (no browser automation)  
**Date:** 2025-07-14  
**Scope:** Keyboard navigation and screen-reader compliance (WCAG 2.1 AA)  
**Requirements checked:** Req-12 AC-1 through AC-7  

---

## Files inspected

| File | Purpose |
|------|---------|
| `frontend/src/index.html` | Markup and document structure |
| `frontend/src/css/variables.css` | Design tokens |
| `frontend/src/css/accessibility.css` | A11y utilities (skip link, sr-only, focus) |
| `frontend/src/css/main.css` | Component styles, focus indicators |
| `frontend/src/js/accessibility.js` | `AccessibilityUtils` module |
| `frontend/src/js/app.js` | Application orchestrator |
| `frontend/src/js/ui.js` | DOM rendering and error handling |

---

## Summary

| Category | Status |
|----------|--------|
| Skip link | ✅ Pass |
| Interactive element types | ✅ Pass |
| Tabindex misuse | ✅ Pass |
| Keyboard activation (Enter/Space on buttons) | ✅ Pass |
| Focus indicators — inputs | ✅ Pass |
| Focus indicators — buttons | ✅ Pass |
| Focus indicators — summary elements | ✅ Pass |
| Focus indicators — table scroll wrapper | ✅ Pass |
| ARIA live regions | ✅ Pass |
| Heading hierarchy | ✅ Pass |
| `<h1>` present and unique | ✅ Pass |
| Labels linked to inputs | ✅ Pass |
| Fieldset / legend for radio groups | ✅ Pass |
| `aria-invalid` / `aria-describedby` for errors | ✅ Pass |
| Native `<form>` with `<button type="submit">` | ✅ Pass |
| Color contrast — text | ✅ Pass (verified via token comments) |
| Reduced motion support | ✅ Pass |
| `aria-hidden` on decorative icons | ⚠️ Minor issue — see Issue 1 |
| Classification badge CSS class names | ⚠️ Minor issue — see Issue 2 |
| Summary cards semantic markup | ⚠️ Minor issue — see Issue 3 |
| Loading spinner announced when hidden | ⚠️ Minor issue — see Issue 4 |
| `initializeSkipLink` keyboard-shortcut tracking | ℹ️ Recommendation — see Issue 5 |

**Result: 4 minor issues and 1 recommendation. No critical blockers for WCAG 2.1 AA.**

---

## Passed Checks

### Skip link (Req-12 AC-1)

`index.html` line 20: `<a href="#main-content" class="skip-link">Ir al contenido principal</a>` is the first element in `<body>`, before the header. `accessibility.css` hides it off-screen via `top: -100%` and snaps it into view on `:focus`. The target `<main id="main-content">` exists. `AccessibilityUtils.initializeSkipLink()` wires the click handler and passes `tabindex="-1"` to the target on activation.

### Interactive elements are native elements (Req-12 AC-1)

Every button is a `<button>` element. Every form field is `<input>`, `<textarea>`, or standard form controls. No `<div>` or `<span>` are used as interactive controls. This guarantees Enter/Space activation and correct role announcements without extra JavaScript.

### Tabindex values (Req-12 AC-1)

No element in the HTML carries a **positive** tabindex value. The only `tabindex` occurrences are:

- `tabindex="0"` on `.table-scroll-wrapper` — correct; makes the scrollable region keyboard-reachable.
- `tabindex="-1"` applied programmatically by `AccessibilityUtils.setFocusManagement()` and `UIController.focusResults()` — correct; used for programmatic focus shifts, not tab order.

### Form submit via Enter key (Req-12 AC-1)

Both `#form-consulta` (line 165) and `#form-manual` (line 272) are native `<form>` elements. Each contains a `<button type="submit">`. The handlers call `e.preventDefault()` and delegate to application logic. Enter key on any focused field inside the form will trigger submit natively.

### Focus indicators — inputs (Req-12 AC-3)

`main.css` lines 162–168 define:
```css
input[type="text"]:focus,
input[type="number"]:focus {
  outline: var(--focus-outline);
  outline-offset: var(--focus-offset);
  border-color: var(--color-primary);
  box-shadow: 0 0 0 1px var(--color-primary);
}
```
`--focus-outline` resolves to `2px solid #1d4ed8` (blue-700). The contrast of #1d4ed8 on white exceeds 3:1 as required by WCAG 1.4.11.

### Focus indicators — buttons (Req-12 AC-3)

`main.css` lines 285–288 define `.btn:focus-visible` with the same `--focus-outline` token. The `.skip-link:focus` rule in `accessibility.css` also uses it. All remaining focusable elements are covered by the global `:focus-visible` rule in `accessibility.css`.

### Focus indicators — `<details>/<summary>` (Req-12 AC-3)

`main.css` lines 500–503 explicitly style `.calculation-details summary:focus-visible` with the focus outline. The `<details>` element `#detalles-calculo` is therefore keyboard-accessible and visibly focused.

### Focus indicators — table scroll wrapper (Req-12 AC-3)

`main.css` lines 404–406 style `.table-scroll-wrapper:focus`. This covers the case where the user reaches the scrollable table via Tab.

### ARIA live regions (Req-12 AC-6)

`index.html` lines 29–44 declare two live regions before any script runs:

- `#status-announcer` — `role="status"`, `aria-live="polite"`, `aria-atomic="true"`
- `#error-announcer` — `role="alert"`, `aria-live="assertive"`, `aria-atomic="true"`

Both are `.sr-only` so they are always in the DOM and always in the accessibility tree. `UIController._announce()` and `AccessibilityUtils.announceToScreenReader()` write to these regions with a 50 ms `setTimeout` to guarantee re-announcement on repeated identical messages.

The results section (`#section-resultados`, line 420) also carries `aria-live="polite"` and `aria-relevant="additions removals"`, providing a second announcement path when the section is revealed.

### Heading hierarchy (Req-12 AC-7)

The document heading tree is correct and unbroken:

```
h1  MarginWise                        (index.html, line 54)
  h2  Seleccioná un producto          (line 72, id="heading-productos")
  h2  Describí tu escenario           (line 161, id="heading-consulta")
    h3  Formulario de simulación manual (line 282, id="heading-manual")
      h4  [sr-only] Campos para descuento porcentual  (line 308)
      h4  [sr-only] Campos para 2×1                   (line 341)
      h4  [sr-only] Campos para combo                 (line 358)
      h4  [sr-only] Campos para margen objetivo       (line 410)
  h2  Resultados                      (line 425)
    h3  Comparación de escenarios     (line 452)
  h2  Explicación                     (line 549)
```

No levels are skipped. The `<h4>` elements inside the scenario field groups are `.sr-only` — invisible to sighted users but present for screen readers to describe the conditional panels.

### Labels linked to inputs (Req-12 AC-7)

Every visible input has an explicit `<label for="…">` or is inside a `<fieldset>` with a `<legend>`. Fieldsets in the product selector and scenario type groups use `aria-labelledby="legend-…"` on the `role="radiogroup"` div. The natural language input `#input-consulta` has `<label for="input-consulta">` (line 185). All inputs also carry `aria-describedby` pointing to their help text and error elements.

### `aria-invalid` and `aria-describedby` for errors (Req-12 AC-5)

`UIController.showError()` sets `aria-invalid="true"` on the field and appends the error element ID to `aria-describedby`. `UIController.clearError()` removes both. `AccessibilityUtils.markFieldInvalid()` and `linkErrorToField()` provide the same behaviour for other call sites. Error elements carry `role="alert"` and `aria-live="assertive"` as a belt-and-suspenders pattern.

### Color contrast (Req-12 AC-4)

`accessibility.css` lines 5–43 include a full contrast reference table with computed ratios for every text/background pair used in the design. All ratios meet or exceed 4.5:1 for normal text and 3:1 for large text and non-text UI components.

### Reduced motion

Both `variables.css` (zeroing transition tokens) and `accessibility.css` (global `animation-duration: 0.01ms !important` rule) respect `prefers-reduced-motion: reduce`. The spinner also stops explicitly in `main.css`.

---

## Issues Found

### Issue 1 — `aria-hidden` attribute used in CSS (not valid)

**File:** `frontend/src/css/main.css`, line 285  
**Severity:** Minor / informational

```css
.classification-badge.profitable::before {
  content: "✓";
  aria-hidden: true;   /* ← CSS property, has no effect */
}
```

`aria-hidden` is an HTML attribute, not a CSS property. Setting it in CSS has no effect. The `::before` pseudo-element inserts a "✓" character. Because pseudo-elements are not part of the DOM, most screen readers already ignore them. However, some older assistive technologies may read the content aloud, potentially announcing "checkmark" or "tick" alongside the already-visible badge text.

**Recommendation:** Remove the `aria-hidden: true` CSS line (it does nothing). To guarantee silence across all AT, change the pseudo-element approach so the classification icon is instead injected by `UIController.renderClassificationBadge()` with `aria-hidden="true"` on the icon `<span>`. This is already done for the JS-rendered badge (`<span class="badge-icon" aria-hidden="true">`). The CSS `::before` pseudo-elements on the static badge classes are redundant once JS has rendered — consider removing them entirely or keeping them only as a no-JS fallback.

---

### Issue 2 — Classification badge CSS class names differ from JS-applied names

**File:** `frontend/src/css/main.css` lines 342–374 vs. `frontend/src/js/ui.js` lines 243–263  
**Severity:** Minor (visual only; no AT impact)

CSS defines:
```css
.classification-badge.profitable { … }
.classification-badge.profitable_reduced_margin { … }
.classification-badge.unprofitable { … }
```

`UIController.renderClassificationBadge()` applies:
```javascript
cssClass: 'badge--profitable'       // ← BEM notation
cssClass: 'badge--reduced-margin'   // ← BEM notation
cssClass: 'badge--unprofitable'     // ← BEM notation
```

The JS classes (`badge--profitable`, `badge--reduced-margin`, `badge--unprofitable`) do not match the CSS selectors (`profitable`, `profitable_reduced_margin`, `unprofitable`). The color-coded badge styling will not render, which means classification state is communicated only via the text label — which is correct for accessibility, but the visual indicators (green/amber/red backgrounds) will be absent at runtime.

**Recommendation:** Align the class names. Either update the CSS selectors to match the JS:
```css
.classification-badge.badge--profitable { … }
.classification-badge.badge--reduced-margin { … }
.classification-badge.badge--unprofitable { … }
```
or update `_classificationMeta()` in `ui.js` to return `cssClass: 'profitable'` etc. to match the existing CSS.

---

### Issue 3 — Summary cards use `<div>` with no semantic markup

**File:** `frontend/src/js/ui.js`, `_renderSummaryCards()`, lines 183–200  
**Severity:** Minor

```javascript
this.resultadoResumen.innerHTML = `
  <div class="summary-card">
    <span class="summary-label">Precio de venta</span>
    <span class="summary-value">${…}</span>
  </div>
  …
`;
```

The summary cards are plain `<div>`/`<span>` elements with no ARIA roles or semantic HTML. Screen readers will read the label and value as adjacent text runs, but there is no structural grouping — a `<dl>` / `<dt>` / `<dd>` or `<table>` pattern would make the relationship between label and value explicit in the accessibility tree.

The containing `#resultado-resumen` element in `index.html` has `aria-label="Resumen de resultados"`, which helps users navigate to the region. The absence of `role` on individual cards is not a WCAG failure but it is a best-practice gap.

**Recommendation:** Replace the `<div>` card structure with a `<dl>` list:
```html
<dl class="result-summary" aria-label="Resumen de resultados">
  <div class="metric-card">
    <dt class="metric-label">Precio de venta</dt>
    <dd class="metric-value">ARS 2.500</dd>
  </div>
  …
</dl>
```
This communicates the term/value relationship to screen readers without changing the visual design.

---

### Issue 4 — Loading spinner `aria-hidden` initial state inconsistency

**File:** `frontend/src/index.html`, line 221  
**Severity:** Minor

```html
<span
  id="loading-indicator"
  class="spinner"
  role="status"
  aria-label="Calculando…"
  hidden
  aria-hidden="true"
>
```

The spinner has both `hidden` (removes from DOM flow and accessibility tree) and `aria-hidden="true"`. When `UIController.setLoading(true)` runs, it sets `spinner.hidden = false` and `spinner.setAttribute('aria-hidden', 'false')`. When `setLoading(false)` runs, it sets `spinner.hidden = true` and `aria-hidden = 'true'`.

The redundancy is harmless. However, the more significant issue is that `role="status"` with `aria-label` on a spinner is a correct pattern for live-region-based announcements. Because the app already announces loading state via the separate `#status-announcer` polite region, the spinner itself does not need `role="status"` — it is a purely decorative element while the separate announcer handles the message. Having both a live region announcer AND a `role="status"` spinner risks double announcements in some screen readers.

**Recommendation:** Remove `role="status"` and `aria-label` from the spinner element. Keep `hidden` and the `aria-hidden` toggle. The polite live region in `#status-announcer` already announces "Calculando…" via `app._setLoading()`.

---

### Issue 5 (Recommendation) — `initializeSkipLink` does not set keyboard-navigation mode

**File:** `frontend/src/js/accessibility.js`, `initializeSkipLink()`, lines 258–272  
**Severity:** Recommendation

The `accessibility.css` global focus fallback rule reads:

```css
[data-focus-keyboard] *:focus {
  outline: var(--focus-outline);
  outline-offset: var(--focus-offset);
}
```

This rule applies the visible focus outline only when `data-focus-keyboard` is set on an ancestor element. However, `accessibility.js` never sets or manages this attribute. Without it, the fallback rule never fires, and users on browsers that do not support `:focus-visible` (older versions of Safari, some AT-driven browsers) may not see focus outlines on mouse-focused elements (which is usually desired) but could also miss outlines when navigating by keyboard if the browser's `:focus-visible` heuristic is incorrect.

**Recommendation:** Add a keyboard detection initializer in `AccessibilityUtils` or `app.init()`:

```javascript
document.addEventListener('keydown', (e) => {
  if (['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    document.documentElement.setAttribute('data-focus-keyboard', '');
  }
});
document.addEventListener('mousedown', () => {
  document.documentElement.removeAttribute('data-focus-keyboard');
});
```

Apply `data-focus-keyboard` to `document.documentElement` (the `<html>` element) so the CSS descendant selector `[data-focus-keyboard] *:focus` matches all elements on the page.

---

## Checklist Reference

| Check | Result | Detail |
|-------|--------|--------|
| All `<button>` use native `<button>` element | ✅ | No `<div role="button">` present |
| All `<input>` have associated `<label>` | ✅ | Explicit `for`/`id` pairs throughout |
| Radio groups use `<fieldset>` + `<legend>` | ✅ | Product selector and scenario type groups |
| No positive `tabindex` values | ✅ | Only `tabindex="0"` and `tabindex="-1"` |
| `:focus`/`:focus-visible` defined for all interactive elements | ✅ | Covered by global `:focus-visible` + per-component rules |
| `aria-live` regions present before JS runs | ✅ | `#status-announcer`, `#error-announcer` in `<body>` |
| `aria-live="polite"` on results section | ✅ | `#section-resultados` |
| `<h1>` on page | ✅ | "MarginWise" in `<header>` |
| Heading hierarchy unbroken | ✅ | h1 → h2 → h3 → h4 |
| Skip link first focusable element | ✅ | Before `<header>` |
| Skip link target exists | ✅ | `<main id="main-content">` |
| `aria-invalid` on invalid fields | ✅ | `UIController.showError()` and `markFieldInvalid()` |
| `aria-describedby` links errors to fields | ✅ | Set at HTML authoring time and reinforced by JS |
| Form submit via Enter key | ✅ | Native `<form>` with `<button type="submit">` |
| Decorative icons hidden from AT | ⚠️ | CSS `aria-hidden` on `::before` has no effect (Issue 1) |
| Classification badge classes match CSS | ⚠️ | Mismatch between JS BEM names and CSS selectors (Issue 2) |
| Summary cards use semantic markup | ⚠️ | Plain `<div>` used instead of `<dl>` (Issue 3) |
| Spinner not double-announced | ⚠️ | `role="status"` on spinner and separate live region both active (Issue 4) |
| `data-focus-keyboard` keyboard-mode tracking | ℹ️ | Attribute never set; CSS fallback rule never fires (Issue 5) |

---

## Priority Fix Order

1. **Issue 2** — Classification badge class name mismatch. This is the only issue that breaks existing functionality (badge colors are invisible at runtime).
2. **Issue 1** — Remove `aria-hidden: true` from CSS `::before` rules; it has no effect and may cause confusion.
3. **Issue 4** — Remove `role="status"` from the spinner to prevent double-announcements.
4. **Issue 5** — Add keyboard-mode detection so the `data-focus-keyboard` CSS fallback rule actually fires.
5. **Issue 3** — Upgrade summary cards to `<dl>` for richer AT semantics (low urgency; not a WCAG violation).
