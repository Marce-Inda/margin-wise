# MarginWise MVP — Security & Compliance Checklist

**Task:** 27.3  
**Date:** 2025-01-27  
**Auditor:** Kiro (automated + static analysis)  
**Scope:** `backend/src/`, `frontend/src/`, `scripts/`, root config files, `backend/template.yaml`

---

## 1. No hardcoded credentials in code

**Status: ✅ Pass**

### What was checked

Scanned all `.js`, `.ts`, `.json`, `.yaml`, `.yml`, and `.sh` files under `backend/src/`, `frontend/src/`, and `scripts/` for:

- AWS access key patterns (`AKIA[A-Z0-9]{16}`)
- `aws_access_key_id` / `aws_secret_access_key` assignments
- Inline `accessKeyId` / `secretAccessKey` values
- `password =`, `api_key =`, `token =`, `secret =` literals with non-placeholder values
- Bearer token strings

### Findings

No hardcoded credentials were found in any source file.

- `backend/src/config/env.js` loads all sensitive configuration from `process.env` variables — no values are inlined.
- `frontend/src/js/app.js` resolves the API base URL from `window.APP_CONFIG` or a fallback constant; no keys are present.
- `backend/template.yaml` accepts `BedrockModelId` and `FrontendUrl` as CloudFormation parameters with safe defaults; no secrets appear in the template.
- `backend/tests/e2e/e2e.test.js` (line 889, 920) includes automated checks that assert no hardcoded secret keys exist in backend source — consistent with this finding.
- `.env.example` (root and `frontend/`) contain only placeholder values and are explicitly noted as safe to commit.

No remediation required.

---

## 2. IAM roles follow least-privilege principle

**Status: ✅ Pass**

### What was checked

Reviewed all IAM `Role` and `Policy` resources in `backend/template.yaml`.

### Findings

Three purpose-scoped IAM roles are defined (lines ~160–280 of `template.yaml`):

| Role | Functions | Permissions |
|---|---|---|
| `ReadProductsRole` | `listProducts`, `calculateMargin`, `simulatePromotion` | `dynamodb:GetItem`, `dynamodb:Query`, `dynamodb:Scan` on `ProductsTable` ARN only |
| `WriteProductsRole` | `createProduct` | `dynamodb:PutItem` on `ProductsTable` ARN only |
| `BedrockRole` | `interpretScenario`, `explainResult` | `bedrock:InvokeModel` scoped to the specific model ARN; `dynamodb:GetItem`, `dynamodb:Query`, `dynamodb:Scan` on `ProductsTable` ARN only |

**Key observations:**

- No wildcard `*` actions appear in any policy statement.
- No wildcard `*` resource ARNs appear — all DynamoDB permissions reference `!GetAtt ProductsTable.Arn` and Bedrock permissions use `!Sub 'arn:aws:bedrock:${AWS::Region}::foundation-model/${BedrockModelId}'`.
- CloudWatch Logs permissions per role are scoped to the ARN of that role's specific log group(s), not `arn:aws:logs:*:*:*`.
- `WriteProductsRole` does not grant `GetItem` or `Scan`, preventing `createProduct` from reading arbitrary catalog data.
- `ReadProductsRole` does not grant `PutItem`, `UpdateItem`, or `DeleteItem`.
- The `ScenariosTable` and `ConfigTable` receive no direct Lambda permissions in the SAM template; they are managed exclusively via SDK calls within functions that already have DynamoDB permissions scoped to `ProductsTable`. If `saveScenario` is ever activated, an explicit `ScenariosTable` write policy should be added to the appropriate role.

No remediation required.

---

## 3. CORS configuration correct

**Status: ⚠️ Warning**

### What was checked

- API Gateway `Cors` block in `backend/template.yaml`
- `Access-Control-Allow-Origin` headers in all Lambda handler response helpers and in `buildErrorResponse` in `backend/src/lib/errorHandler.js`

### Findings

**Template (correct):** The SAM API Gateway resource uses a parameterized origin:

```yaml
# backend/template.yaml, ApiGateway.Properties.Cors
Cors:
  AllowOrigin: !Sub "'${FrontendUrl}'"
```

This resolves to the value passed as the `FrontendUrl` CloudFormation parameter (e.g., `https://d1234abcd.cloudfront.net` in production), which is correct.

**Lambda handlers (wildcard — warning):** Every handler defines a local `response()` helper and the shared `buildErrorResponse()` in `errorHandler.js` both emit:

```js
'Access-Control-Allow-Origin': '*'
```

Affected files and approximate line numbers:

| File | Line |
|---|---|
| `backend/src/handlers/calculateMarginHandler.js` | 57 |
| `backend/src/handlers/createProductHandler.js` | 63 |
| `backend/src/handlers/explainResultHandler.js` | 49 |
| `backend/src/handlers/interpretScenarioHandler.js` | 53 |
| `backend/src/handlers/listProductsHandler.js` | 114 |
| `backend/src/handlers/simulatePromotionHandler.js` | 55 |
| `backend/src/lib/errorHandler.js` (`buildErrorResponse`) | 249 |

### Impact assessment

In production, API Gateway's CORS preflight (`OPTIONS`) response will correctly use the scoped `FrontendUrl` value because that is controlled by the SAM template. However, the **actual Lambda response headers** (`200`, `400`, `503`, etc.) carry `Access-Control-Allow-Origin: *`. Browsers enforce CORS based on the response header from the resource endpoint, not only the preflight. This means any origin can read Lambda responses in production, negating the CORS restriction.

This is not an MVP blocker — the app contains no authentication tokens and business data is not user-specific — but it should be corrected before any multi-tenant or authenticated use.

### Recommended remediation

Inject `FRONTEND_URL` into each handler (it is already available as `process.env.FRONTEND_URL`) and use it in the response helper:

```js
// In each handler's response() helper, replace:
'Access-Control-Allow-Origin': '*'

// With:
'Access-Control-Allow-Origin': process.env.FRONTEND_URL || '*'
```

Apply the same change to `buildErrorResponse` in `backend/src/lib/errorHandler.js` (line 249). This ensures both success and error responses use the configured origin.

---

## 4. CloudWatch logging without sensitive data

**Status: ✅ Pass**

### What was checked

- `backend/src/lib/errorHandler.js` — logging policy, `structuredLog`, `logError`, `logInfo`, `logWarn`
- All six Lambda handlers under `backend/src/handlers/`

### Findings

**errorHandler.js** has an explicit logging policy at the top of the file (lines ~1–26) that lists prohibited and permitted fields. The `structuredLog` function emits only: `level`, `handler`, `event`, `requestId`, `timestamp`, `code`, `statusCode`, and any `extra` fields the caller supplies.

Spot checks of all handler log calls confirm that none pass financial values as `extra` fields:

- `calculateMarginHandler.js:328` — logs `{ promotionType }` only, not price, cost, or margin values.
- `interpretScenarioHandler.js:368` — logs `{ intent, hasExplanation }` — the intent string (e.g., `"simulate_discount"`) is a classification label, not a financial figure; acceptable.
- `interpretScenarioHandler.js:294` — logs `{ intent, productCount }` for clarification events — again no financial data.
- `listProductsHandler.js:150` — logs `{ count, filter }` — `count` is a product list length (safe); `filter` is a string like `"all"` or `"demo"` (safe).
- `simulatePromotionHandler.js` — all log calls pass only `{ promotionType }`.
- `createProductHandler.js` — logs `request_received`, `validation_failed`, `product_created` with no field values included.
- `explainResultHandler.js:187` — logs `request_complete` with no business data.

**`logError` specifically excludes the error message text** (line ~300 of `errorHandler.js`): only `error.code` and `error.statusCode` are recorded. This prevents user-supplied strings from leaking into logs via error messages.

One minor note: `env.js` (line ~110) logs `console.error` with the raw exception message from JSON.parse failures on `RENTABILITY_THRESHOLDS`. This message would be something like `"Unexpected token x in JSON at position 3"` — it contains no business data, so it is acceptable. No remediation required.

---

## 5. `.env` files in `.gitignore`

**Status: ⚠️ Warning**

### What was checked

- Root `.gitignore`
- `backend/.gitignore`
- `frontend/.gitignore`
- Presence of any actual `.env` files (non-example) in the repository

### Findings

**No actual `.env` files with real values exist** in the repository. The only environment files present are:

- `.env.example` (root) — placeholder values only, safe to commit ✅
- `frontend/.env.example` — placeholder values only, safe to commit ✅

**`backend/.gitignore` and `frontend/.gitignore` cover `.env` correctly:**

`backend/.gitignore` includes:
```
.env
.env.local
.env.*.local
```

`frontend/.gitignore` includes:
```
.env
.env.local
.env.development.local
.env.test.local
.env.production.local
```

**Root `.gitignore` is missing.** There is no `.gitignore` file at the repository root (`/margin-wise/.gitignore`). The subdirectory gitignores provide some protection, but Git evaluates `.gitignore` files relative to the directory they appear in. A file like `.env` or `.env.deployed` created at the repo root would **not** be ignored by any existing `.gitignore` and would be staged for commit.

The deployment script `scripts/deploy-backend.sh` is documented to create `.env.deployed` after a successful deploy. Without a root `.gitignore`, that file would be tracked.

### Remediation applied

A root `.gitignore` was created at `/.gitignore` during this audit. It covers:

- `.env`, `.env.local`, `.env.*.local`, `.env.deployed`
- `node_modules/`, `dist/`, `build/`
- AWS SAM artefacts: `.aws-sam/`, `samconfig.toml`
- Logs, coverage output, IDE files, OS metadata files

No existing tracked files needed to be untracked — no `.env` files were present at the root.
