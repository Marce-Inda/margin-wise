# MarginWise MVP — Performance Baseline

**Version:** 1.0  
**Date:** 2025-07-16  
**Scope:** MVP demo deployment, low-traffic usage (~1,000 requests/month)  
**Requirements reference:** RNF-03, Req-14 AC-8

---

## 1. Lambda Cold Start Measurement

### What is a cold start

When a Lambda function has not been invoked recently, AWS must initialize the execution environment (download the deployment package, start the Node.js runtime, run module-level code) before the handler runs. This one-time overhead is the **cold start** (reported by CloudWatch as `initDuration`). Subsequent invocations on the same warm container skip this step entirely.

### Expected ranges — Node.js 18 / 512 MB

| Function | Bundle size estimate | Expected cold start |
|---|---|---|
| `listProducts` | ~3 MB (SDK + decimal.js layer) | 300–600 ms |
| `createProduct` | ~3 MB | 300–600 ms |
| `calculateMargin` | ~3 MB | 300–600 ms |
| `simulatePromotion` | ~3 MB | 300–600 ms |
| `interpretScenario` | ~3 MB | 400–700 ms (Bedrock SDK) |
| `explainResult` | ~3 MB | 400–700 ms (Bedrock SDK) |

> **Acceptable cold start threshold:** ≤ 1,000 ms for all handlers. Cold starts are uncommon in a demo with periodic traffic; they do not count toward the 500 ms warm-response target (Req-14 AC-8).

### How to measure after deployment

**CloudWatch Logs Insights** — run this query against any function's log group to extract `initDuration` from Lambda's REPORT lines:

```
# Replace /aws/lambda/marginwise-calculate-margin-dev with the target log group.
# Change the time window to cover your first few invocations post-deploy.

fields @timestamp, @initDuration, @duration, @billedDuration, @memorySize, @maxMemoryUsed
| filter @type = "REPORT" and ispresent(@initDuration)
| sort @timestamp desc
| limit 50
```

**Interpretation:**  
- `@initDuration` — cold start overhead in milliseconds  
- `@duration` — total handler execution time (includes cold start if present)  
- `@maxMemoryUsed` — confirm whether 512 MB is sufficient or can be right-sized

**Console path:** CloudWatch → Log Insights → select log group → paste query → Run.

**CLI equivalent:**

```bash
aws logs start-query \
  --log-group-name "/aws/lambda/marginwise-calculate-margin-dev" \
  --start-time $(date -d '1 hour ago' +%s) \
  --end-time $(date +%s) \
  --query-string 'fields @initDuration, @duration | filter @type="REPORT" and ispresent(@initDuration) | sort @timestamp desc | limit 20'
```

Then retrieve results:

```bash
aws logs get-query-results --query-id <query-id-from-above>
```

---

## 2. API Response Time (excluding Bedrock)

### Target

**≤ 500 ms** end-to-end (API Gateway + Lambda warm execution + DynamoDB round-trip), per Req-14 AC-8. This target applies to all deterministic handlers; Bedrock handlers (`interpretScenario`, `explainResult`) are exempt.

### Expected warm-response breakdown

| Handler | DynamoDB read | Computation | Serialization | Expected total (warm) |
|---|---|---|---|---|
| `listProducts` | ~5–15 ms (Scan ~3 items) | <1 ms | <1 ms | **20–50 ms** |
| `createProduct` | ~5–10 ms (GetItem + PutItem) | <1 ms | <1 ms | **20–40 ms** |
| `calculateMargin` | ~5–10 ms (GetItem) | <1 ms | <1 ms | **15–30 ms** |
| `simulatePromotion` | ~5–15 ms (GetItem × 1–3) | <1 ms | <1 ms | **20–50 ms** |

API Gateway adds ~5–20 ms of its own overhead. All estimates assume DynamoDB on-demand in the same AWS region as the Lambda functions.

### Measuring with curl

Replace `$API_URL` with the deployed API Gateway endpoint (e.g., `https://abc123.execute-api.us-east-1.amazonaws.com/dev`).

**List products:**
```bash
curl -w "\n\nTiming:\n  DNS lookup:     %{time_namelookup}s\n  TCP connect:    %{time_connect}s\n  TLS handshake:  %{time_appconnect}s\n  TTFB:           %{time_starttransfer}s\n  Total:          %{time_total}s\n" \
     -s -o /dev/null \
     "$API_URL/api/products"
```

**Calculate margin (discount scenario):**
```bash
curl -w "\n\nTiming:\n  Total: %{time_total}s\n" \
     -s -o /dev/null \
     -X POST "$API_URL/api/scenarios/discount" \
     -H "Content-Type: application/json" \
     -d '{"productId": "cafe_mediano", "discountPercent": 20}'
```

**2x1 promotion:**
```bash
curl -w "\n\nTiming:\n  Total: %{time_total}s\n" \
     -s -o /dev/null \
     -X POST "$API_URL/api/scenarios/2x1" \
     -H "Content-Type: application/json" \
     -d '{"productId": "cafe_mediano"}'
```

> **Tip:** Run each command twice and use the second result — the first call may still hit a cold container.

**Batch timing across all deterministic endpoints:**
```bash
for ENDPOINT in "/api/products" "/api/scenarios/discount" "/api/scenarios/target-margin"; do
  RESULT=$(curl -w "%{time_total}" -s -o /dev/null \
    -X POST "$API_URL$ENDPOINT" \
    -H "Content-Type: application/json" \
    -d '{"productId":"cafe_mediano","discountPercent":10,"targetMarginPercent":40}')
  echo "$ENDPOINT → ${RESULT}s"
done
```

---

## 3. DynamoDB On-Demand Billing Verification

### Status: ✅ Verified

All three DynamoDB tables in `backend/template.yaml` use `BillingMode: PAY_PER_REQUEST`:

| Table resource | Table name | `BillingMode` | TTL |
|---|---|---|---|
| `ProductsTable` | `marginwise-products-mvp` | `PAY_PER_REQUEST` ✅ | Not set (products are permanent) |
| `ScenariosTable` | `marginwise-scenarios-mvp` | `PAY_PER_REQUEST` ✅ | 30 days (`expiresAt`) ✅ |
| `ConfigTable` | `marginwise-config-mvp` | `PAY_PER_REQUEST` ✅ | Not set (config is permanent) |

**What this means:** There are no provisioned-throughput charges. The account is billed only for actual read and write requests consumed. For an MVP demo with minimal traffic, monthly DynamoDB costs will be a few cents or less.

**Post-deployment verification command:**

```bash
aws dynamodb describe-table --table-name marginwise-products-mvp \
  --query 'Table.BillingModeSummary.BillingMode' --output text
# Expected output: PAY_PER_REQUEST

aws dynamodb describe-table --table-name marginwise-scenarios-mvp \
  --query 'Table.BillingModeSummary.BillingMode' --output text
# Expected output: PAY_PER_REQUEST

aws dynamodb describe-table --table-name marginwise-config-mvp \
  --query 'Table.BillingModeSummary.BillingMode' --output text
# Expected output: PAY_PER_REQUEST
```

---

## 4. Monthly Cost Estimate

### Assumptions (MVP demo — low traffic)

| Parameter | Value |
|---|---|
| Total requests per month | 1,000 |
| Split: deterministic handlers (80%) | 800 requests |
| Split: Bedrock handlers (20%) | 200 requests |
| Lambda memory | 512 MB |
| Average duration — deterministic handlers | 50 ms |
| Average duration — Bedrock handlers | 5,000 ms |
| DynamoDB reads per request | 1–2 |
| DynamoDB writes per request | 0.1 (10% of requests create a product) |
| Bedrock model | Claude 3 Haiku |
| Tokens per Bedrock request | ~500 input + ~300 output |
| AWS Region | us-east-1 |
| Free Tier | Assumed **not** in use (worst case) |

### Lambda

AWS pricing (us-east-1, as of mid-2025):  
- Requests: $0.20 per million → 1,000 requests ≈ **$0.0002**  
- Duration: $0.0000166667 per GB-second (512 MB = 0.5 GB)

| Handler group | Requests | Avg duration | GB-seconds | Cost |
|---|---|---|---|---|
| Deterministic (listProducts, calculateMargin, simulatePromotion, createProduct) | 800 | 50 ms | 800 × 0.05 × 0.5 = 20 | ~$0.0003 |
| Bedrock (interpretScenario, explainResult) | 200 | 5,000 ms | 200 × 5 × 0.5 = 500 | ~$0.0083 |
| **Lambda total** | | | | **~$0.009** |

### DynamoDB

AWS pricing (on-demand, us-east-1):  
- Read Request Unit (RRU): $0.25 per million  
- Write Request Unit (WRU): $0.25 per million  

| Operation | Count/month | Cost |
|---|---|---|
| Reads (~1,500 RRUs at 1–2 per request) | 1,500 | ~$0.0004 |
| Writes (~100 WRUs at ~0.1 per request) | 100 | ~$0.00003 |
| **DynamoDB total** | | **< $0.001** |

### API Gateway

AWS pricing: $3.50 per million requests (REST API)

| Metric | Value | Cost |
|---|---|---|
| 1,000 requests | 0.001 M | **~$0.004** |

### Amazon Bedrock — Claude 3 Haiku

AWS pricing (us-east-1, Claude 3 Haiku):  
- Input: $0.00025 per 1,000 tokens  
- Output: $0.00125 per 1,000 tokens  

| Call type | Requests | Input tokens | Output tokens | Cost |
|---|---|---|---|---|
| `interpretScenario` | 100 | 100 × 500 = 50K | 100 × 150 = 15K | ~$0.013 + $0.019 = $0.032 |
| `explainResult` | 100 | 100 × 400 = 40K | 100 × 300 = 30K | ~$0.010 + $0.038 = $0.048 |
| **Bedrock total** | | | | **~$0.080** |

> Bedrock dominates the cost even at low volume. If the natural language interface is used heavily, costs scale linearly with requests.

### CloudFront + S3

| Resource | Usage estimate | Cost |
|---|---|---|
| S3 storage (< 10 MB static assets) | < 1 GB | **< $0.001** |
| S3 GET requests (page loads) | ~500 | **< $0.001** |
| CloudFront data transfer (< 100 MB/month) | 0.1 GB × $0.0085/GB | **< $0.001** |
| CloudFront requests (10K) | 10K × $0.0075/10K | **~$0.008** |

### CloudWatch

CloudWatch Logs ingestion: $0.50 per GB. Estimated log volume for 1,000 invocations at ~1 KB each = ~1 MB → **< $0.001**.

### Total monthly estimate

| Service | Estimated cost |
|---|---|
| Lambda (compute + invocations) | ~$0.009 |
| DynamoDB (reads + writes) | ~$0.001 |
| API Gateway | ~$0.004 |
| Amazon Bedrock (Claude 3 Haiku) | ~$0.080 |
| CloudFront + S3 | ~$0.010 |
| CloudWatch Logs | ~$0.001 |
| **Total** | **~$0.10 – $0.15/month** |

> **If Bedrock is not used** (form-only mode): total drops to **< $0.03/month**.  
> **At 10,000 requests/month:** scale linearly — expect **~$1.00–$1.50/month** with Bedrock, **~$0.25** without.

---

## 5. Performance Baseline Summary

| Metric | Target | Expected (MVP) | Source |
|---|---|---|---|
| Lambda cold start — deterministic handlers | ≤ 1,000 ms | 300–600 ms | Node.js 18 / 512 MB benchmark |
| Lambda cold start — Bedrock handlers | ≤ 1,000 ms | 400–700 ms | Node.js 18 / 512 MB benchmark |
| API response time — `listProducts` (warm) | ≤ 500 ms | 20–50 ms | DynamoDB Scan ~3 items |
| API response time — `calculateMargin` (warm) | ≤ 500 ms | 15–30 ms | DynamoDB GetItem + pure math |
| API response time — `simulatePromotion` (warm) | ≤ 500 ms | 20–50 ms | DynamoDB GetItem × 1–3 |
| API response time — `createProduct` (warm) | ≤ 500 ms | 20–40 ms | DynamoDB GetItem + PutItem |
| API response time — `interpretScenario` (warm) | No hard target | 2,000–8,000 ms | Bedrock latency varies |
| API response time — `explainResult` (warm) | No hard target | 2,000–8,000 ms | Bedrock latency varies |
| DynamoDB billing mode | PAY_PER_REQUEST | ✅ Verified in template.yaml | All 3 tables confirmed |
| Lambda timeout — deterministic handlers | 30 s (configured) | Well under target | SAM Globals |
| Lambda timeout — Bedrock handlers | 60 s (configured) | Dependent on Bedrock | Per-function override |
| Lambda memory | 512 MB | Sufficient for Node.js + SDK | SAM Globals |
| Estimated monthly cost (1K req/month) | < $1.00 | ~$0.10–$0.15 | See Section 4 |
| CloudWatch log retention | 30 days | ✅ Configured | All 6 log groups |
| Lambda error rate target | < 1% | Measured post-deploy | CloudWatch alarm set at 5 errors/5 min |
| Lambda P99 duration alarm | 10,000 ms | Configured for all 6 functions | CloudWatch alarms in template.yaml |

---

## 6. Post-Deployment Checklist

Run these steps immediately after the first `sam deploy`:

```bash
# 1. Confirm all DynamoDB tables are on on-demand billing
for TABLE in marginwise-products-mvp marginwise-scenarios-mvp marginwise-config-mvp; do
  MODE=$(aws dynamodb describe-table --table-name $TABLE \
    --query 'Table.BillingModeSummary.BillingMode' --output text 2>/dev/null)
  echo "$TABLE: $MODE"
done

# 2. Invoke listProducts cold and capture initDuration
aws lambda invoke \
  --function-name marginwise-list-products-dev \
  --payload '{}' /tmp/response.json && cat /tmp/response.json

# 3. Check CloudWatch for the cold start report (wait ~30 seconds after invocation)
aws logs filter-log-events \
  --log-group-name /aws/lambda/marginwise-list-products-dev \
  --filter-pattern "REPORT" \
  --query 'events[-1].message' --output text

# 4. Warm-response timing for calculateMargin
API_URL="https://<your-api-id>.execute-api.us-east-1.amazonaws.com/dev"
curl -w "Response time: %{time_total}s\n" -s -o /tmp/margin.json \
  -X POST "$API_URL/api/scenarios/discount" \
  -H "Content-Type: application/json" \
  -d '{"productId":"cafe_mediano","discountPercent":20}'
cat /tmp/margin.json | python3 -m json.tool
```

---

*All cost figures are estimates based on published AWS pricing as of mid-2025. Actual costs may vary by region, usage pattern, and Free Tier eligibility. Verify current pricing at [aws.amazon.com/pricing](https://aws.amazon.com/pricing).*
