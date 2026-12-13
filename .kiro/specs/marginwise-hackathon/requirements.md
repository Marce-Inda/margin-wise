# Requirements: MarginWise Hackathon Documentation

## Overview

The goal of this spec is to leave a clear entry point in GitHub for the hackathon jury to evaluate MarginWise. The documentation must accurately describe what is working today — the browser-local Manual Mode deployed on Amplify — and explain what will be available once the AWS backend is connected.

No code changes are allowed. This spec only creates or updates documentation files.

**Source:** GitHub issue #4 — "Preparar la documentación de MarginWise para el jurado"

---

## Constraints (apply to every task)

- Do not modify any file in `frontend/src/`, `frontend/src/js/`, `backend/src/`, or `backend/template.yaml`.
- Do not change API routes, JSON contracts, or environment variables.
- Do not move or rename existing files.
- Do not reorganize the directory structure.
- Do not assert that Bedrock is working unless it has been verified in a live deployment.
- Do not assert that a test passed unless it was actually executed.
- Reuse existing content from `docs/05-demo-y-plan-de-implementacion.md`, `docs/03-arquitectura-tecnica.md`, and `backend/README.md` wherever possible — do not duplicate.
- Keep every status accurate: Implemented / Partial / Planned / Not verified.

---

## Requirements

### Req 1 — README reflects the actual deployed state

**User story:** As a jury member, I want to open the GitHub README and immediately understand what MarginWise does, where it is running, and how to verify it without reading the entire repository.

**Acceptance criteria:**

- AC-1: The README has a prominent "Live Demo" or "Estado del proyecto" section near the top that links to `https://margin-wise-web.amplify.app/` and describes it as the operational mode (Manual Mode, browser-local engine, no backend required).
- AC-2: The README describes the two modes — Manual Mode (operational) and AWS Mode (requires backend deployment) — and explains what works in each.
- AC-3: The README includes a reproducible verification step for the 2×1 café case: select Café Mediano, choose 2×1 with quantity 30, verify ARS 37.500 revenue, ARS 40.500 cost, −ARS 3.000 profit.
- AC-4: The README links to the architecture document, the demo guide, and the test results that already exist in the repository.
- AC-5: The README does not describe AWS backend features (DynamoDB, Bedrock, Lambda) as "working" unless they have been verified in a live deployment.
- AC-6: The README does not introduce new sections that duplicate content already in `docs/` — it links instead.

### Req 2 — HACKATHON.md provides the hackathon narrative

**User story:** As a jury member, I want to read a brief document explaining the problem MarginWise solves, the approach taken, what was built during the hackathon, and what remains for a production deployment.

**Acceptance criteria:**

- AC-1: `HACKATHON.md` exists at the repository root.
- AC-2: The document states the problem in one paragraph: small businesses lose money on promotions because they cannot calculate the real impact before publishing.
- AC-3: The document describes the approach: deterministic engine for all financial calculations, Bedrock only for natural language interpretation and explanation.
- AC-4: The document lists what was built and verified during the hackathon (Manual Mode, engine.bundle.js, ManualClient, UI enhancements, 884 backend tests, 168 frontend tests).
- AC-5: The document clearly separates what is verified today from what requires AWS deployment (DynamoDB, Lambda, API Gateway, Bedrock).
- AC-6: The document explains the 503 fallback mechanism: in AWS Mode, if the backend is unreachable, the app switches to ManualClient automatically.
- AC-7: The document is no longer than one page (approximately 400–600 words).
- AC-8: The document links to `DEMO.md` for the step-by-step demo guide.

### Req 3 — DEMO.md provides a step-by-step demo guide with expected values

**User story:** As a jury member or presenter, I want a concrete step-by-step guide to run the demo, with the exact numbers I should see at each step, so I can verify the application is working correctly.

**Acceptance criteria:**

- AC-1: `DEMO.md` exists at the repository root.
- AC-2: The guide starts from `https://margin-wise-web.amplify.app/` — no local setup required.
- AC-3: Step 1: select Café Mediano and verify base margin (price ARS 2.500, cost ARS 1.350, profit ARS 1.150, margin 46.00%).
- AC-4: Step 2: apply 20% discount and verify (scenario price ARS 2.000, profit ARS 650, margin 32.50%, classification "Margen reducido desde 20 % hasta menos de 40 %").
- AC-5: Step 3: apply 2×1 with quantity 30 and verify (15 promotions, ARS 37.500 revenue, ARS 40.500 cost, −ARS 3.000 total profit, classification "No rentable").
- AC-6: Step 4: use target-margin calculator asking for 40% margin and verify the required price (ARS 2.250, profit ARS 900, margin 40.00%).
- AC-7: Each step states the expected values clearly so the reader can confirm without guessing.
- AC-8: The guide notes which features require the AWS backend (natural language query form) and which work in Manual Mode only.
- AC-9: The guide reuses the narrative from `docs/05-demo-y-plan-de-implementacion.md` where applicable — it does not rewrite it.
- AC-10: `DEMO.md` is concise (approximately 300–500 words plus a steps table).

### Req 4 — Capability matrix documents what is verified, partial, and planned

**User story:** As a jury member, I want a single place to see which capabilities are working today, which depend on enabling AWS, and which are planned for future versions.

**Acceptance criteria:**

- AC-1: Either `HACKATHON.md` or `README.md` contains a capability table with three columns: Capability, Status (Implemented / Partial / Planned / Not verified), and Notes.
- AC-2: The table covers: margin calculation, discount simulation, 2×1 simulation, combo simulation, target-margin calculator, natural language queries (Bedrock), AI explanation (Bedrock), DynamoDB product catalog, 503 fallback to ManualClient, WCAG 2.1 AA accessibility.
- AC-3: "Implemented" is only used for capabilities that have passing tests or have been verified manually in this session.
- AC-4: "Not verified" is used for Bedrock integration and DynamoDB because they have not been tested in a live AWS environment.
- AC-5: The table does not include capabilities that are out of scope for the MVP (bank connections, invoice generation, CSV import).

### Req 5 — Internal links are valid and consistent

**User story:** As a jury member, I want every link in the new documents to open a real file without 404 errors.

**Acceptance criteria:**

- AC-1: Every internal link in `README.md`, `HACKATHON.md`, and `DEMO.md` points to a file that exists in the repository at the linked path.
- AC-2: The Amplify URL `https://margin-wise-web.amplify.app/` is reachable (verify with a fetch or by noting it was confirmed in issue #1 and issue #3).
- AC-3: No link points to a file that was moved, renamed, or does not yet exist.
