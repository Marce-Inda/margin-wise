# Implementation Plan: MarginWise Hackathon Documentation

## Overview

This plan implements issue #4 — "Preparar la documentación de MarginWise para el jurado". All tasks are purely documentary: no code, no API changes, no infrastructure changes. Every task creates or updates a Markdown file only.

**Constraints that apply to every task:**
- Do not modify `frontend/src/`, `backend/src/`, or `backend/template.yaml`.
- Do not change API routes, JSON contracts, or environment variables.
- Do not move or rename existing files.
- Do not assert Bedrock is working unless verified in a live deployment.
- Reuse content from existing docs rather than duplicating it.

---

## Tasks

- [x] 1. Add "Estado del proyecto / Live Demo" section to `README.md`
  - Insert a new section near the top of `README.md` (after the opening paragraph, before the Table of Contents) with:
    - A direct link to `https://margin-wise-web.amplify.app/` labeled as the live demo.
    - A one-paragraph description of Manual Mode: operational today, browser-local engine, no backend required.
    - A two-row summary table: **Manual Mode** (operational, Amplify) and **AWS Mode** (requires backend deployment).
  - Do not remove or reorganize any existing section.
  - Do not describe Lambda, DynamoDB, or Bedrock as "working" in this section.
  - _Requirements: Req 1 AC-1, AC-2, AC-5_

- [x] 2. Add reproducible verification step to `README.md`
  - After the "Estado del proyecto" section added in task 1, add a "Verificación rápida" subsection with the following exact steps and expected values:
    1. Open `https://margin-wise-web.amplify.app/`
    2. Select **Café Mediano** from the product list.
    3. Choose **Promoción 2×1** and enter quantity **30**.
    4. Click **Calcular escenario**.
    5. Verify: 15 promotions, ARS 37.500 total revenue, ARS 40.500 total cost, −ARS 3.000 total profit, classification **No rentable**.
  - _Requirements: Req 1 AC-3_

- [x] 3. Add documentation links section to `README.md`
  - Add or update the existing Documentation table in `README.md` to include:
    - `HACKATHON.md` — Hackathon narrative and capability summary
    - `DEMO.md` — Step-by-step demo guide with expected values
    - All existing links already in the Documentation section (do not remove them)
  - Only add `HACKATHON.md` and `DEMO.md` rows — these files will be created in tasks 4 and 5.
  - _Requirements: Req 1 AC-4, AC-6_

- [x] 4. Create `HACKATHON.md` at the repository root
  - [x] 4.1 Write the problem statement paragraph
    - One paragraph, approximately 80–100 words: small businesses lose money on promotions because they cannot calculate the real impact before publishing. MarginWise solves this by letting owners simulate any promotion — discount, 2×1, combo — with exact, deterministic calculations before going live.
    - _Requirements: Req 2 AC-2_

  - [x] 4.2 Write the technical approach section
    - One paragraph explaining the architecture decision: deterministic engine (pricingEngine.js, formulas.js) for all financial calculations; Bedrock only for natural language interpretation and plain-language explanation. The AI never calculates margin.
    - _Requirements: Req 2 AC-3_

  - [x] 4.3 Write the "Built and verified" section
    - Bullet list of what was built and confirmed working during the hackathon:
      - Browser-local engine (`engine.bundle.js` + `ManualClient`) — no backend required
      - Discount, 2×1, combo, and target-margin simulations
      - Rentability labels, per-hundred phrase, operation totals for multi-unit scenarios
      - 503 fallback: AWS Mode automatically switches to ManualClient when backend is unreachable
      - 884 backend unit and integration tests passing
      - 168 frontend tests passing
      - WCAG 2.1 AA accessible interface
    - _Requirements: Req 2 AC-4, AC-6_

  - [x] 4.4 Write the capability matrix
    - Table with columns: Capability | Status | Notes
    - Rows to include (use the status values: Implemented / Partial / Not verified / Planned):
      - Margin calculation — Implemented
      - Discount simulation (%) — Implemented
      - 2×1 simulation — Implemented
      - Combo simulation — Implemented
      - Target-margin calculator — Implemented
      - Quantity multiplier (operation totals) — Implemented
      - Natural language queries (Bedrock) — Not verified (requires live AWS + Bedrock access)
      - AI plain-language explanation (Bedrock) — Not verified (requires live AWS + Bedrock access)
      - DynamoDB product catalog — Not verified (requires live AWS deployment)
      - 503 fallback to ManualClient — Implemented
      - WCAG 2.1 AA accessibility — Implemented
    - _Requirements: Req 2 AC-5; Req 4 AC-1 through AC-5_

  - [x] 4.5 Add link to DEMO.md and close the document
    - Final line: "Para el guion de demo paso a paso con cifras exactas, ver [DEMO.md](DEMO.md)."
    - Total length: 400–600 words.
    - _Requirements: Req 2 AC-7, AC-8_

- [x] 5. Create `DEMO.md` at the repository root
  - [x] 5.1 Write the opening and prerequisites
    - One sentence: "Esta guía no requiere configuración local. Abrí `https://margin-wise-web.amplify.app/` en cualquier navegador."
    - Note which steps require the AWS backend: the natural language query form is hidden in Manual Mode; all form-based scenarios work without a backend.
    - _Requirements: Req 3 AC-2, AC-8_

  - [x] 5.2 Write Step 1 — Base margin for Café Mediano
    - Action: Select **Café Mediano**, choose **Descuento porcentual**, enter **0%**, quantity **1**, click **Calcular**.
    - Expected values: price ARS 2.500 · cost ARS 1.350 · profit ARS 1.150 · margin 46.00% · classification **Rentable desde 40 %**.
    - _Requirements: Req 3 AC-3_

  - [x] 5.3 Write Step 2 — 20% discount
    - Action: Same product, enter **20%** discount, quantity **1**, click **Calcular**.
    - Expected values: scenario price ARS 2.000 · profit ARS 650 · margin 32.50% · classification **Margen reducido desde 20 % hasta menos de 40 %** · difference in profit: −ARS 500.
    - _Requirements: Req 3 AC-4_

  - [x] 5.4 Write Step 3 — 2×1 promotion with 30 units
    - Action: Select **Promoción 2×1**, quantity **30**, click **Calcular**.
    - Expected values: 15 promotions · total revenue ARS 37.500 · total cost ARS 40.500 · total profit −ARS 3.000 · classification **No rentable por debajo de 20 %**.
    - _Requirements: Req 3 AC-5_

  - [x] 5.5 Write Step 4 — Target-margin calculator
    - Action: Select **Margen objetivo**, enter **40%**, quantity **1**, click **Calcular**.
    - Expected values: required price ARS 2.250 · profit ARS 900 · margin 40.00% · classification **Rentable desde 40 %**.
    - _Requirements: Req 3 AC-6_

  - [x] 5.6 Add closing note and reference to existing docs
    - One paragraph: "Para el guion de presentación completo y los criterios de evaluación, ver [`docs/05-demo-y-plan-de-implementacion.md`](docs/05-demo-y-plan-de-implementacion.md)."
    - Total length: 300–500 words plus the steps table.
    - _Requirements: Req 3 AC-9, AC-10_

- [x] 6. Verify internal links across all three files
  - For each link added in tasks 1–5, confirm the target file exists at the linked path:
    - `docs/01-vision-y-alcance.md` ✓
    - `docs/02-requisitos-funcionales.md` ✓
    - `docs/03-arquitectura-tecnica.md` ✓
    - `docs/04-seguridad-y-uso-responsable.md` ✓
    - `docs/05-demo-y-plan-de-implementacion.md` ✓
    - `backend/README.md` ✓
    - `frontend/README.md` ✓
    - `HACKATHON.md` — created in task 4 ✓
    - `DEMO.md` — created in task 5 ✓
  - Run: `grep -rn '\](.*\.md)' README.md HACKATHON.md DEMO.md` and manually verify each path exists.
  - _Requirements: Req 5 AC-1, AC-3_

- [x] 7. Final review — git diff and consistency check
  - Run `git diff` and confirm:
    - Only `README.md`, `HACKATHON.md`, and `DEMO.md` were modified or created.
    - No file in `frontend/src/`, `backend/src/`, or `backend/template.yaml` was touched.
    - All expected values in `DEMO.md` match the engine output verified in the marginwise-delivery spec (commit c772168).
  - Confirm the Amplify URL is mentioned and accurate.
  - Confirm no capability is marked "Implemented" unless it was verified in this session or in the marginwise-delivery spec.
  - _Requirements: Req 1 AC-5; Req 4 AC-3, AC-4_

## Notes

- Tasks 1–3 modify `README.md`. Do them in order: add the section first (task 1), then the verification step (task 2), then update the documentation table (task 3).
- Tasks 4 and 5 create new files. They can be done in parallel but task 5.6 references task 4, so finish task 4 before closing task 5.
- Task 6 depends on tasks 1–5 being complete.
- Task 7 is the final checkpoint — run it last.
- Expected values in tasks 5.2–5.5 were computed by the engine in commit c772168 and verified with Node.js smoke tests. Do not change them.
