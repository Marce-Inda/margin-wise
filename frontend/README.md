# MarginWise Frontend

Static web application for the MarginWise price and promotion simulator. It lets small business owners select a product, describe a scenario (discount, 2×1, combo, or target-margin), and immediately see the impact on profit and margin — with or without an internet connection to the backend.

The frontend communicates with AWS Lambda functions through API Gateway and degrades gracefully when Bedrock (natural-language interpretation) is unavailable: all numeric calculations still work via the manual fallback form.

---

## Table of Contents

1. [Architecture overview](#architecture-overview)
2. [Prerequisites](#prerequisites)
3. [Environment variables](#environment-variables)
4. [Local development](#local-development)
5. [Running tests](#running-tests)
6. [Build process and cache busting](#build-process-and-cache-busting)
7. [Deployment](#deployment)
8. [Accessibility testing](#accessibility-testing)

---

## Architecture overview

```
frontend/
├── src/
│   ├── index.html          # Single-page application shell; all sections defined here
│   ├── css/
│   │   ├── variables.css   # Design tokens: colors, spacing, typography (loads first)
│   │   ├── accessibility.css  # Focus rings, skip-link, .sr-only, aria-live styling
│   │   └── main.css        # Layout, components, responsive breakpoints
│   ├── js/
│   │   ├── formatter.js    # formatCurrency / formatPercent / formatDelta — display only
│   │   ├── accessibility.js  # AccessibilityUtils: skip-link, screen-reader announcements
│   │   ├── api.js          # APIClient class — HTTP calls to API Gateway endpoints
│   │   ├── ui.js           # UIController — DOM rendering and state transitions
│   │   └── app.js          # MarginWiseApp — orchestrates API + UI + event handling
│   └── data/
│       └── products.json   # Fallback product catalog (used offline or when API is unreachable)
└── tests/
    ├── formatter.test.js   # Unit tests for currency and number formatting
    ├── accessibility.test.js  # Tests for ARIA utilities and announcements
    └── app.test.js         # Tests for MarginWiseApp flow and event handling
```

### Script loading order

Scripts are loaded with `defer` in `index.html` in dependency order:

```
formatter.js → accessibility.js → api.js → ui.js → app.js
```

`app.js` is the entry point. It waits for `DOMContentLoaded`, then constructs `APIClient` and `UIController` and calls `app.init()`.

### Runtime API configuration

`APIClient` resolves the backend URL in this order of priority:

1. `window.APP_CONFIG.apiBaseUrl` — injected at deploy time by `scripts/deploy-frontend.sh`
2. `process.env.VITE_API_BASE_URL` — set at build time (if using a bundler)
3. `http://localhost:3000` — local development fallback

### Graceful degradation

- **Bedrock unavailable** (HTTP 503 from `/api/scenario/interpret`): `app.js` calls `ui.showFormFallback()`, which hides the natural-language input and reveals the manual scenario form. All calculations continue normally.
- **API unreachable** on load: `app.js` falls back to `data/products.json` for the product catalog.

---

## Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| Node.js | ≥ 18 | For running tests and the build script |
| npm | ≥ 9 | Installed with Node.js |
| Python 3 | any | Alternative dev server (`python -m http.server`) |
| AWS CLI | ≥ 2 | Required for deployment only |

---

## Environment variables

Copy `.env.example` to `.env` and set the values before running the dev server or deploying.

```bash
cp .env.example .env
```

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `VITE_API_BASE_URL` | Yes (deployed) | `http://localhost:3000` | API Gateway base URL from the backend deployment |
| `VITE_DEBUG` | No | `false` | Set to `true` for verbose `[APIClient]` console output |
| `VITE_APP_NAME` | No | `MarginWise` | Application name string |
| `VITE_APP_VERSION` | No | value in `package.json` | Displayed version string |

> **Never commit `.env` to source control.** The `.gitignore` excludes it.

The deploy script also reads two additional variables from the shell or from `.env.deployed` (written by `scripts/deploy-backend.sh`):

| Variable | Required for deployment | Description |
|----------|------------------------|-------------|
| `S3_BUCKET_NAME` | Yes | S3 bucket that hosts the frontend assets |
| `API_BASE_URL` | Yes | Injected into `dist/js/config.js` as `window.APP_CONFIG.apiBaseUrl` |
| `CLOUDFRONT_DISTRIBUTION_ID` | No | If set, the deploy script invalidates the CloudFront cache |
| `AWS_REGION` | No | Defaults to `us-east-1` |

---

## Local development

### Option 1 — Python HTTP server (no dependencies)

```bash
cd frontend
python -m http.server 8000 --directory src
```

Open `http://localhost:8000` in your browser. This is the `npm run dev` default.

The API calls will target `http://localhost:3000` (the SAM CLI default). Start the backend with:

```bash
cd backend
sam local start-api --port 3000
```

### Option 2 — npm script

```bash
cd frontend
npm install   # first time only
npm run dev
```

This runs the same Python server via the `scripts.dev` entry in `package.json`.

### Option 3 — npx serve (alternative)

```bash
npx serve frontend/src -l 8000
```

### Working offline

If the backend is not running, `app.js` automatically loads `src/data/products.json` as the product catalog. The manual form works without an API, but results will not be returned because there is no calculation engine in the browser. For fully offline demos, point `VITE_API_BASE_URL` at a SAM local or mock server.

---

## Running tests

```bash
cd frontend
npm install   # first time only
npm test
```

Tests run with [Jest](https://jestjs.io/) in the `jest-environment-jsdom` environment (simulates a browser DOM). The test suite covers:

| File | What it tests |
|------|--------------|
| `tests/formatter.test.js` | `formatCurrency`, `formatPercent`, `formatDelta` output for ARS and edge cases |
| `tests/accessibility.test.js` | `AccessibilityUtils` announcements, skip-link wiring, focus management |
| `tests/app.test.js` | `MarginWiseApp` initialization, product selection, Bedrock fallback flow |

### Watch mode

```bash
npm run test:watch
```

### Single file

```bash
npx jest tests/formatter.test.js
```

---

## Build process and cache busting

The frontend is pure static HTML/CSS/JS — no bundler is required for the application to run. The build step copies `src/` to `dist/` and injects the runtime API configuration.

### Build

```bash
cd frontend
npm run build
```

This runs two sub-scripts in sequence:

```
npm run build:js   → mkdir -p dist && cp -r src/* dist/
npm run build:css  → (placeholder for future CSS minification)
```

### Cache busting strategy

Static assets (JS and CSS) use HTTP `Cache-Control: no-cache, no-store, must-revalidate` when synced to S3 — set by `scripts/deploy-frontend.sh`. HTML files receive `max-age=0, no-cache` so the browser always re-fetches `index.html` on navigation.

For long-lived caching in future versions, rename assets with a content hash (e.g. `main.a1b2c3.js`) and reference them from `index.html`. The deploy script's S3 sync command can then use `max-age=31536000, immutable` for versioned files while keeping `index.html` uncached.

### Runtime config injection

`scripts/deploy-frontend.sh` generates `dist/js/config.js` at deploy time:

```js
// Auto-generated — do not edit manually
window.APP_CONFIG = {
  apiBaseUrl: "https://abc123.execute-api.us-east-1.amazonaws.com",
  environment: "prod",
  version: "0.1.0"
};
```

It then injects `<script src="js/config.js"></script>` into `dist/index.html` before the application scripts, so `APIClient` reads the correct endpoint without a build-time bundler.

---

## Deployment

### Quick deploy (from the repo root)

```bash
npm run build --prefix frontend && ./scripts/deploy-frontend.sh --env prod
```

### Full deployment sequence

```bash
# 1. Deploy the backend first; it writes .env.deployed with the API endpoint.
./scripts/deploy-backend.sh --env prod

# 2. Build the frontend and deploy to S3/CloudFront.
npm run build --prefix frontend
./scripts/deploy-frontend.sh --env prod
```

### What the deploy script does

1. Checks prerequisites (`aws`, `node`, `npm`, `curl`)
2. Loads `.env` and `.env.deployed` (auto-populated by the backend deploy)
3. Runs `npm install` in `frontend/`
4. Copies `src/` to `dist/` and generates `dist/js/config.js` with the live API URL
5. Syncs `dist/` to S3, applying cache headers
6. Invalidates the CloudFront distribution cache (if `CLOUDFRONT_DISTRIBUTION_ID` is set)
7. Reports the live frontend URL

### Skip verification

```bash
./scripts/deploy-frontend.sh --env prod --skip-verify
```

### Deploy to dev or staging

```bash
./scripts/deploy-frontend.sh --env dev
./scripts/deploy-frontend.sh --env staging
```

The `--env` flag is included in the generated `config.js` and in log output. Use separate S3 buckets and CloudFront distributions per environment.

### Manual S3 upload (without the script)

```bash
# Build
npm run build --prefix frontend

# Inject config manually
cat > frontend/dist/js/config.js <<EOF
window.APP_CONFIG = { apiBaseUrl: "YOUR_API_GATEWAY_URL", environment: "prod", version: "0.1.0" };
EOF

# Sync
aws s3 sync frontend/dist s3://YOUR_BUCKET --delete \
  --cache-control "no-cache, no-store, must-revalidate"
```

---

## Accessibility testing

The frontend targets **WCAG 2.1 AA** compliance (Req-12). Every interactive element is keyboard-navigable, color contrast is ≥ 4.5:1 for text, and state changes are announced to screen readers via `aria-live` regions.

### Automated tools

Run these against the local dev server (`http://localhost:8000`):

| Tool | How to run | What it checks |
|------|-----------|----------------|
| [axe DevTools](https://www.deque.com/axe/devtools/) | Browser extension | WCAG violations, missing labels, contrast |
| [WAVE](https://wave.webaim.org/) | Browser extension or `https://wave.webaim.org` | Structural errors, ARIA misuse |
| [Lighthouse](https://developer.chrome.com/docs/lighthouse) | Chrome DevTools → Lighthouse tab | Accessibility score, color contrast, tap targets |
| [axe-core CLI](https://github.com/dequelabs/axe-core-npm) | `npx @axe-core/cli http://localhost:8000` | Automated WCAG scan from the terminal |

### Manual keyboard checklist

Verify these on every change to the HTML or interactive JS:

- [ ] Tab through the entire page without a mouse — every control is reachable
- [ ] Skip link (`Ir al contenido principal`) appears on first Tab press and jumps to `#main-content`
- [ ] Radio buttons navigate with arrow keys; Tab moves to the next group
- [ ] Form submission works with Enter on a focused button
- [ ] Loading state: spinner is hidden from screen readers (`aria-hidden="true"`); status announced via `#status-announcer`
- [ ] Error messages appear next to the relevant field (`aria-describedby`) and are announced immediately (`aria-live="assertive"`)
- [ ] Results section announced when populated (`aria-live="polite"` on `#section-resultados`)
- [ ] Comparison table is navigable by cell with a screen reader
- [ ] `<details>` / `<summary>` expand/collapse with Space or Enter

### Manual screen reader checklist

Test with at least one of:

- **NVDA** (Windows, free) + Firefox or Chrome
- **VoiceOver** (macOS/iOS, built-in) + Safari
- **TalkBack** (Android, built-in) + Chrome

Verify:

- [ ] Page title and landmark regions (`banner`, `main`, `contentinfo`) are announced on load
- [ ] Product selection announces the selected product name
- [ ] Loading state is announced when an API call starts
- [ ] Classification badge (`profitable` / `profitable_reduced_margin` / `unprofitable`) is read as a status
- [ ] Bedrock fallback notice is announced when shown
- [ ] All form field labels are read before the input

### Responsive and zoom testing

- Resize the browser from 320 px (mobile) → 768 px (tablet) → 1024 px+ (desktop) and confirm layout does not break
- Zoom to 200% (`Ctrl +` five times) and verify no content is clipped or hidden
- Confirm touch targets are ≥ 44 × 44 px on mobile (use Chrome DevTools device toolbar)

---

## Modo Manual vs. Modo AWS

MarginWise puede correr de dos formas según la configuración:

### Modo Manual (sin servidor)

No requiere ninguna variable de entorno. Todos los cálculos se ejecutan en el navegador usando `engine.bundle.js`, que empaqueta las librerías del backend.

**Cómo iniciar:**
```bash
cd frontend
npm run dev
# Abrí http://localhost:8000
```

El formulario manual (`form-manual`) estará visible desde el inicio. No se realiza ninguna llamada HTTP a la API para los cálculos.

### Modo AWS (con servidor)

Requiere que `window.APP_CONFIG.apiBaseUrl` o la variable de entorno `VITE_API_BASE_URL` contengan la URL del API Gateway desplegado.

**Ejemplo con variable de entorno:**
```bash
VITE_API_BASE_URL=https://<api-id>.execute-api.us-east-1.amazonaws.com npm run dev
```

O bien, en el HTML antes del script de la app:
```html
<script>
  window.APP_CONFIG = { apiBaseUrl: 'https://<api-id>.execute-api.us-east-1.amazonaws.com' };
</script>
```

En modo AWS, el formulario de lenguaje natural (Bedrock) está visible. Si el servidor retorna 503, los cálculos se ejecutan localmente de forma automática.

### Regenerar `engine.bundle.js`

Cuando cambie algún archivo en `backend/src/lib/`, regenerá el bundle:

```bash
cd frontend
npm run build:engine
```

> **Nota:** `engine.bundle.js` es un archivo generado. No lo edites manualmente. Si usás control de versiones, podés agregarlo a `.gitignore` o commitearlo como artefacto pre-construido según la convención del equipo.
