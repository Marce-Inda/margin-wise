# MarginWise — Accessibility Test Report

**Spec:** marginwise-mvp · Task 24.2  
**Requirements covered:** Req-12 AC-2 through AC-10  
**Date:** 2024-01-15  
**Tester:** Automated static analysis (axe-core 4.14.1 + manual code audit)  
**Standard:** WCAG 2.1 AA

---

## 1. Methodology

This report covers three layers of analysis, performed in sequence.

### 1.1 Automated axe-core scan

axe-core 4.14.1 ran against `frontend/src/index.html` via jsdom 22 in a Node.js environment. Rule set: `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `best-practice`. The environment does not load external CSS or execute app JavaScript (deferred scripts), so CSS-computed style rules (color contrast, visibility) are evaluated independently.

### 1.2 Programmatic contrast ratio audit

A custom Node.js script computed contrast ratios for every foreground/background color pair defined in `variables.css`. Values were cross-checked against WCAG 2.1 SC 1.4.3 (normal text ≥ 4.5:1, large text ≥ 3:1) and SC 1.4.11 (non-text UI ≥ 3:1).

### 1.3 Static code audit

Manual review of:
- `frontend/src/index.html` — semantic structure, ARIA attributes, heading hierarchy, form labels, landmark regions, skip links
- `frontend/src/css/accessibility.css` — focus styles, screen-reader utilities, error text, live regions
- `frontend/src/css/main.css` — responsive layout, zoom support, spinner, button sizing
- `frontend/src/css/variables.css` — design tokens, color definitions
- `frontend/src/js/accessibility.js` — `AccessibilityUtils` API, live region management
- `frontend/src/js/ui.js` — `UIController` DOM manipulation, error display, aria-invalid, focus management

---

## 2. Issues Found Before Fixes

Three contrast failures were identified during the programmatic audit:

| ID | Severity | Pair | Measured | Required | Location |
|----|----------|------|----------|----------|----------|
| C-1 | **Major** | `#dc2626` on `#fef2f2` | 4.41:1 | ≥ 4.5:1 | `.error-text` / `.field-error` color | 
| C-2 | **Major** | `#16a34a` on `#ffffff` | 3.30:1 | ≥ 4.5:1 | `.delta-positive` text in comparison table |
| C-3 | **Minor** | `rgba(255,255,255,0.85)` on `#2563eb` | 4.20:1 | ≥ 4.5:1 | `.header-tagline` text |

No structural violations were found (0 axe violations). Three axe "incomplete" items were confirmed as false positives from the headless jsdom environment (see §3.3).

---

## 3. Acceptance Criterion Results

### AC-2 — Semantic HTML (`<button>`, `<input>`, `<label for>`)

**Status: ✅ PASS**

All 14 form inputs have correct `<label for="…">` associations verified by ID lookup. Native semantic elements are used throughout:

- `<button type="submit">` for all form submissions
- `<button type="button">` for non-submit actions (Reintentar, Ver más)
- `<input type="radio">`, `<input type="checkbox">`, `<input type="number">`, `<input type="text">` with native semantics
- `<fieldset>` + `<legend>` wrapping all radio groups and the combo checkbox group
- `<table>` with `<caption>`, `<thead>`, `<th scope="col">`, `<th scope="row">` for the comparison table
- `<details>` / `<summary>` for the collapsible calculation detail
- `<header role="banner">`, `<main id="main-content" role="main">`, `<footer role="contentinfo">` as page landmarks
- `<section aria-labelledby="…">` for each major content block
- `<nav>`-equivalent skip link at page top

No ARIA roles override native semantics. No `<div>` or `<span>` is used in place of an interactive element.

---

### AC-3 — Visible Focus Indicator with ≥ 4.5:1 Contrast

**Status: ✅ PASS**

Focus ring defined in `variables.css`:
```css
--focus-outline: 2px solid #1d4ed8;  /* blue-700 */
--focus-offset: 2px;
```

Contrast ratio of `#1d4ed8` on `#ffffff`: **6.70:1** (non-text threshold: 3:1; actual threshold per WCAG 2.1 SC 1.4.11: 3:1 for UI components).  
Contrast ratio of `#1d4ed8` on `#f9fafb` (gray-50 sections): **6.41:1** — both pass.

Focus styles applied at three levels:
1. `:focus-visible` global catch-all in `accessibility.css` — covers links, details, tabindex elements
2. `input:focus` / `button:focus-visible` explicit styles in `main.css`
3. `[data-focus-keyboard] *:focus` legacy fallback for browsers without `:focus-visible`

The skip link gains a visible focus frame via `.skip-link:focus { top: var(--space-2) }` and the same `--focus-outline` rule.

The spinner animation is paused via `@media (prefers-reduced-motion: reduce)` in both `accessibility.css` and `main.css`.

---

### AC-4 — All Text Contrast ≥ 4.5:1 (WCAG AA)

**Status: ✅ PASS** (after fixes applied — see §4)

Full audit results:

| Color pair | Ratio | Pass |
|---|---|---|
| `#111827` (primary text) on `#ffffff` | 17.74:1 | ✅ |
| `#4b5563` (secondary text) on `#ffffff` | 7.56:1 | ✅ |
| `#6b7280` (tertiary text) on `#ffffff` | 4.83:1 | ✅ |
| `#6b7280` (tertiary text) on `#f9fafb` | 4.63:1 | ✅ |
| `#2563eb` (primary blue) on `#ffffff` | 5.17:1 | ✅ |
| `#2563eb` (primary blue) on `#f9fafb` | 4.95:1 | ✅ |
| `#dc2626` (error) on `#ffffff` (required `*`) | 4.83:1 | ✅ |
| **`#b91c1c` (error-text) on `#fef2f2`** | **5.91:1** | **✅ Fixed** |
| **`#b91c1c` (error-text) on `#ffffff`** | **6.47:1** | **✅ Fixed** |
| `#14532d` (profitable-text) on `#f0fdf4` | 8.70:1 | ✅ |
| `#78350f` (reduced-margin-text) on `#fffbeb` | 8.75:1 | ✅ |
| `#7f1d1d` (unprofitable-text) on `#fef2f2` | 9.16:1 | ✅ |
| `#0c4a6e` (info-text) on `#f0f9ff` | 8.87:1 | ✅ |
| `#ffffff` on `#2563eb` (button label) | 5.17:1 | ✅ |
| `#ffffff` on `#1e40af` (button hover) | 8.72:1 | ✅ |
| `#475569` (secondary btn) on `#ffffff` | 7.58:1 | ✅ |
| **`rgba(255,255,255,0.95)` on `#2563eb`** | **4.82:1** | **✅ Fixed** |
| **`#15803d` (success-text) on `#ffffff`** | **5.02:1** | **✅ Fixed** |
| **`#15803d` (success-text) on `#f9fafb`** | **4.80:1** | **✅ Fixed** |
| `#4b5563` (table col header) on `#f3f4f6` | 6.87:1 | ✅ |
| `#4b5563` (footer text) on `#f9fafb` | 7.23:1 | ✅ |
| `#6b7280` (footer disclaimer) on `#f9fafb` | 4.63:1 | ✅ |
| `#dc2626` (delta-negative text) on `#ffffff` | 4.83:1 | ✅ |
| `#6b7280` (delta-neutral text) on `#ffffff` | 4.83:1 | ✅ |

Non-text UI components (borders, focus rings, icons) checked against 3:1:

| Pair | Ratio | Pass |
|---|---|---|
| `#1d4ed8` (focus ring) on `#ffffff` | 6.70:1 | ✅ |
| `#1d4ed8` (focus ring) on `#f9fafb` | 6.41:1 | ✅ |
| `#0369a1` (info border) on `#f0f9ff` | 5.57:1 | ✅ |
| `#16a34a` (success border) on `#ffffff` | 3.30:1 | ✅ (3:1 threshold for UI) |

---

### AC-5 — Error Messages with Text + `aria-describedby` + `aria-invalid`

**Status: ✅ PASS**

All six form fields with potential errors follow the correct pattern:

**Static HTML:**
- Each `<input>` has `aria-describedby="ayuda-{field} error-{field}"` linking both help text and the error container
- Each error container is `<p id="error-{field}" class="error-text" role="alert" aria-live="assertive" hidden>`
- Errors display text (never icon-only) and include a left border for a non-color visual cue

**Dynamic JS (ui.js `showError`):**
1. Sets `field.setAttribute('aria-invalid', 'true')`
2. Appends the error container ID to `aria-describedby` if not already present
3. Sets error text content and removes `hidden`
4. Falls back to the assertive live region if no field container element is found

**Dynamic JS (ui.js `clearError`):**
1. Removes `aria-invalid` attribute
2. Clears and hides the error element

All 14 `aria-describedby` ID references resolve to existing DOM elements (verified by lookup).

---

### AC-6 — `aria-live` Regions for Result Announcements

**Status: ✅ PASS**

Two dedicated live regions exist in `index.html` before any JavaScript runs:

| Element | `aria-live` | `role` | Purpose |
|---|---|---|---|
| `#status-announcer` | `polite` | `status` | Loading, success states |
| `#error-announcer` | `assertive` | `alert` | Error messages |

Additional contextual live regions:
- `#section-resultados`: `aria-live="polite" aria-relevant="additions removals"` — entire results section announced when revealed
- `#clasificacion-badge`: `role="status" aria-atomic="true"` — classification badge
- `#fallback-notice`: `aria-live="polite" role="status"` — Bedrock unavailability notice
- Six `role="alert" aria-live="assertive"` on individual field error paragraphs

`AccessibilityUtils.announceToScreenReader()` clears then sets the region text with a 50 ms timeout, ensuring identical consecutive messages re-trigger announcement. `UIController._announce()` mirrors this pattern.

`UIController.focusResults()` moves keyboard focus to `#heading-resultados` after results render, providing an additional signal for assistive technologies with weak live-region support.

---

### AC-7 — `<h1>` Present; Logical Heading Hierarchy

**Status: ✅ PASS**

Full heading tree as found in the source:

```
h1  MarginWise                          (page title, in <header>)
h2    Seleccioná un producto            (Section 1)
h2    Describí tu escenario             (Section 2)
h3      Necesito un poco más de información  (clarification panel)
h3      Formulario de simulación manual (fallback form)
h4        Campos para descuento…        (sr-only section labels)
h4        Campos para 2×1…
h4        Campos para combo…
h4        Campos para margen objetivo…
h2    Resultados                        (Section 3)
h3      Comparación de escenarios
h2    Explicación                       (Section 4)
```

Observations:
- Exactly one `<h1>` on the page; no levels are skipped
- All `<h4>` headings inside the manual form are `class="sr-only"` — they are present for screen readers but invisible visually, correctly labeling the conditional field groups
- Each `<section>` is labelled with `aria-labelledby` pointing to its own `<h2>`
- The `<header>` landmark is not part of the main heading count but `<h1>` is inside it, which is correct HTML5 practice

No `<h2>` skips to `<h4>` or any other gap.

---

### AC-8 — Alt Text on Images and Icons

**Status: ✅ PASS**

There are **zero `<img>` elements** in the page. All visual embellishments use Unicode emoji/symbols in `<span aria-hidden="true">`.

Decorative spans with `aria-hidden="true"`:

| Content | Location | Purpose |
|---|---|---|
| `📊` | `<h1>` | Decorative logo emoji |
| `1`, `2` | Section `h2` step badges | Decorative step numbers |
| `*` (×5) | Required field indicators | Visual asterisk (sr-only text "(obligatorio)" provides meaning) |
| `🔍` | "Analizar" button icon | Decorative |
| ` ` (spinner) | Loading indicator | The `<span>` itself has `aria-label="Calculando…"` |
| `📐` | "Calcular" button icon | Decorative |
| `ℹ` | Details `<summary>` icon | Decorative |
| `·` | Footer separator | Decorative |

The loading spinner has `role="status" aria-label="Calculando…"` for the visible state, plus `aria-hidden="true"` while hidden.

No icon is used as the sole conveyor of meaning.

---

### AC-9 — Data in Tabular and Text Formats

**Status: ✅ PASS**

**Comparison table (`#tabla-comparacion`):**
- `<caption class="sr-only">` provides a full text description of the table purpose
- `<thead>` with `<th scope="col" id="col-base|col-escenario|col-diferencia">` for column headers
- `<th scope="row">` for each row (Precio, Costo, Ganancia, Margen)
- Data cells use `headers="col-base"` etc., linking them to their column headings
- The scroll wrapper has `tabindex="0"` and `aria-label` so keyboard users can scroll it
- `border-collapse: collapse` and full-width layout in `accessibility.css`

**Summary cards (`#resultado-resumen`):**
- Rendered by `UIController._renderSummaryCards()` as labelled metric/value pairs
- `aria-label="Resumen de resultados"` on the container
- Each card has a `<span class="summary-label">` and `<span class="summary-value">`

**Text format:**
- Classification badge (`#clasificacion-badge`) includes both icon (`aria-hidden`) and text label (`<span class="badge-text">`) plus `aria-label="Rentabilidad: Rentable"` on the container
- Results section live announcement: "Los resultados del escenario están disponibles." followed by focus movement to heading

**Expandable formula detail:**
- `<details>/<summary>` with a `<dl>` (definition list) pairing labels and computed values — accessible to AT via native semantics

---

### AC-10 — 200% Zoom Without Horizontal Scroll

**Status: ✅ PASS** (by code analysis)

Design choices that ensure layout integrity at 200% text zoom:

| Mechanism | Evidence |
|---|---|
| All spacing uses `rem` units | `variables.css` — entire spacing scale is `rem`-based |
| Body and containers use `overflow-wrap: break-word` | `main.css §18` — applied to all major containers |
| `overflow-x: hidden` on `body`, `main`, `section` | `main.css §18` — prevents horizontal overflow |
| Comparison table in `overflow-x: auto` scroll wrapper | `main.css §12` — table can scroll independently without breaking page layout |
| Input `font-size: max(16px, …)` | `main.css §4` — prevents iOS Safari auto-zoom at <16px |
| `min-width: 28rem` on table (not on page) | Table may need horizontal scroll at zoom; the wrapper is the only horizontal scroller |
| `max-width: 100%` defensive limit on all content blocks | `main.css §18` |
| `prefers-reduced-motion` stops spinner animation | `accessibility.css §9` and `main.css §7` |
| Mobile-first responsive breakpoints at 768px and 1024px | Containers reflow rather than overflow |

The CSS `rem` unit causes text zoom (changing `html { font-size }`) to proportionally increase all padding, margins, and minimum heights, so touch targets remain ≥ 44px even at 200%.

---

## 4. Fixes Applied

Three contrast failures were corrected as part of this task.

### Fix 1 — Error text on tinted background (C-1)

**File:** `frontend/src/css/variables.css`

Added `--color-error-text: #b91c1c` as a new token for text use. The existing `--color-error: #dc2626` is retained for borders, icons, and required indicators where it appears on white (4.83:1, passes).

**File:** `frontend/src/css/accessibility.css`

Changed `.error-text, .field-error { color }` from `var(--color-error)` to `var(--color-error-text)`.

| Before | After |
|---|---|
| `#dc2626` on `#fef2f2` → 4.41:1 ❌ | `#b91c1c` on `#fef2f2` → 5.91:1 ✅ |
| `#dc2626` on `#ffffff` → 4.83:1 ✅ | `#b91c1c` on `#ffffff` → 6.47:1 ✅ |

---

### Fix 2 — Delta-positive text color (C-2)

**File:** `frontend/src/css/variables.css`

Added `--color-success-text: #15803d` as a new token for text-on-background use. The existing `--color-success: #16a34a` is retained for borders (non-text, 3:1 threshold).

**File:** `frontend/src/css/main.css`

Changed `.delta-positive { color }` from `var(--color-profitable)` to `var(--color-success-text)`.

| Before | After |
|---|---|
| `#16a34a` on `#ffffff` → 3.30:1 ❌ | `#15803d` on `#ffffff` → 5.02:1 ✅ |
| `#16a34a` on `#f9fafb` → 3.15:1 ❌ | `#15803d` on `#f9fafb` → 4.80:1 ✅ |

---

### Fix 3 — Header tagline opacity (C-3)

**File:** `frontend/src/css/main.css`

Changed `.header-tagline { color }` from `rgba(255,255,255,0.85)` to `rgba(255,255,255,0.95)`.

| Before | After |
|---|---|
| effective `#dee8fc` on `#2563eb` → 4.20:1 ❌ | effective `#f7f9fe` on `#2563eb` → 4.82:1 ✅ |

---

## 5. Axe-core Incomplete Items — Analysis

Three items were returned as `incomplete` (requires manual verification) rather than violations.

| axe Rule | Conclusion |
|---|---|
| `color-contrast` on `.skip-link` | **False positive.** jsdom has no Canvas API, so axe cannot compute contrast for the skip link. Manual calculation: `#ffffff` on `#2563eb` = **5.17:1** — passes. |
| `landmark-one-main` | **False positive.** `<main id="main-content" role="main">` is present. axe marks this incomplete because jsdom renders without CSS, so it cannot evaluate element visibility. The element is not hidden or display:none in the source. |
| `page-has-heading-one` | **False positive.** `<h1>` is present in `<header>`. Same root cause as above — axe cannot confirm visibility without computed styles. |

None of these require code changes.

---

## 6. Keyboard Navigation Audit

Verified by reading the interaction model in `app.js` and `accessibility.js`:

- **Skip link:** First tab stop, moves focus to `#main-content`. Implemented in `AccessibilityUtils.initializeSkipLink()`.
- **Tab order:** Skip link → product radios → query input → Analizar button → (manual form when visible) → results heading (programmatic on submit).
- **Arrow keys on radio groups:** Native browser radio group behavior via `<fieldset>/<legend>` and `role="radiogroup"`.
- **Scenario type toggle:** When a radio changes `name="scenarioType"`, `app.js._handleScenarioTypeChange()` shows/hides field groups via `hidden` attribute (not `display:none` via class), preserving DOM order.
- **Escape key:** Clears the results error banner.
- **Tab-index usage:** Only `tabindex="-1"` (programmatic focus) and `tabindex="0"` (scroll wrapper). No positive tabindex values that would disrupt natural order.
- **Button minimum target:** All buttons have `min-height: var(--touch-target-min)` = 44px.

---

## 7. Screen Reader Interaction Model

Verified by reading the ARIA structure and `AccessibilityUtils` / `UIController` code:

| Interaction | Announcement |
|---|---|
| Page load | Products load → "X productos disponibles." (polite) |
| Product selected | "Producto seleccionado: Café Mediano" (polite) |
| Form submitted | "Calculando…" via spinner `aria-label` + `_announce()` (polite) |
| Results ready | Section `aria-live="polite"` fires + "Los resultados del escenario están disponibles." + focus moves to `#heading-resultados` |
| Bedrock unavailable | "El modo de lenguaje natural no está disponible. Podés usar el formulario manual." (polite) |
| Field error | `aria-invalid="true"` set + error container unhidden (linked via `aria-describedby`) + assertive live region |
| Form invalid on submit | Focus moves to first invalid field + "Formulario tiene N error(es). Por favor corrija." (assertive) |
| Classification badge | `aria-label="Rentabilidad: Rentable"` read when badge renders |

---

## 8. Summary

| Req | Criterion | Before | After |
|---|---|---|---|
| AC-2 | Semantic HTML | ✅ Pass | ✅ Pass |
| AC-3 | Focus indicator ≥ 4.5:1 | ✅ Pass | ✅ Pass |
| AC-4 | All text contrast ≥ 4.5:1 | ⚠ 3 failures | ✅ Pass |
| AC-5 | Error messages + aria-describedby + aria-invalid | ✅ Pass | ✅ Pass |
| AC-6 | aria-live for results | ✅ Pass | ✅ Pass |
| AC-7 | h1 + heading hierarchy | ✅ Pass | ✅ Pass |
| AC-8 | Alt text on images/icons | ✅ Pass | ✅ Pass |
| AC-9 | Data in table and text formats | ✅ Pass | ✅ Pass |
| AC-10 | 200% zoom, no horizontal scroll | ✅ Pass | ✅ Pass |

**Overall WCAG 2.1 AA compliance status: PASS** (after three contrast fixes applied).

The page passes all automated axe-core WCAG 2.1 AA rules (0 violations, 35 passes). The three incomplete items are confirmed false positives from the headless analysis environment.

---

## 9. Limitations of This Report

- **No live browser testing:** Computed styles (from CSS variables resolving at runtime) could not be evaluated in a real browser. All contrast values were calculated programmatically from the token values in `variables.css`. Actual values may differ if any CSS cascade overrides are present in browser-specific stylesheets.
- **No real screen reader test:** The ARIA model was reviewed statically and by code reading. A live NVDA/VoiceOver session may surface announcement ordering or timing issues not detectable here.
- **JavaScript-rendered content not tested:** axe ran on the static HTML. Dynamic content inserted by `UIController.renderResults()`, `renderProductSelector()`, and `renderExplanation()` was reviewed by code audit but not subjected to automated scanning. The ARIA model of those insertions appears correct.
- **CSS pseudo-elements:** `::before` content on `.classification-badge` (✓, ⚠, ✗ symbols) is marked with `aria-hidden: true` in CSS pseudo-element spec but this CSS property is not recognized — the badge `aria-label` attribute on the container provides the accessible name regardless.

---

*Report generated by automated static analysis. For production sign-off, supplement with a live browser + screen reader session using NVDA/Firefox or VoiceOver/Safari.*
