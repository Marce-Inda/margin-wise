# MarginWise – Operational Troubleshooting Runbook

> **Requirement:** RNF-01 – Exactness and reproducibility: all deployments must be documented and reproducible.

This runbook is the first stop for diagnosing production and staging issues. It assumes you have AWS CLI configured with appropriate credentials and access to the AWS account where MarginWise is deployed.

---

## Table of Contents

1. [Quick Reference](#1-quick-reference)
2. [Common Errors and Solutions](#2-common-errors-and-solutions)
3. [CloudWatch Log Inspection](#3-cloudwatch-log-inspection)
4. [DynamoDB Query Tools](#4-dynamodb-query-tools)
5. [Bedrock Testing (Manual Query)](#5-bedrock-testing-manual-query)
6. [Performance Tuning](#6-performance-tuning)
7. [Scaling Considerations](#7-scaling-considerations)
8. [Monitoring and Alerting Setup](#8-monitoring-and-alerting-setup)

---

## 1. Quick Reference

### Resource names (default: `dev` environment)

| Resource | Name |
|---|---|
| DynamoDB – products | `marginwise-products-mvp` |
| DynamoDB – scenarios | `marginwise-scenarios-mvp` |
| DynamoDB – config | `marginwise-config-mvp` |
| Lambda – list products | `marginwise-list-products-dev` |
| Lambda – create product | `marginwise-create-product-dev` |
| Lambda – calculate margin | `marginwise-calculate-margin-dev` |
| Lambda – simulate promotion | `marginwise-simulate-promotion-dev` |
| Lambda – interpret scenario | `marginwise-interpret-scenario-dev` |
| Lambda – explain result | `marginwise-explain-result-dev` |
| CloudWatch log group prefix | `/aws/lambda/marginwise-*-dev` |
| SAM stack name | `marginwise-mvp` (adjust per environment) |

Replace `-dev` with `-staging` or `-prod` for other environments.

### Key environment variables

| Variable | Purpose | Default |
|---|---|---|
| `AWS_REGION` | Deployment region | — |
| `DYNAMODB_TABLE_NAME` | Products table name | `marginwise-products-mvp` |
| `BEDROCK_MODEL_ID` | Bedrock model identifier | `anthropic.claude-3-haiku-20240307-v1:0` |
| `FRONTEND_URL` | Allowed CORS origin | `http://localhost:3000` |
| `RENTABILITY_THRESHOLD_SAFE` | Safe margin % threshold | `40` |
| `RENTABILITY_THRESHOLD_CAUTION` | Caution margin % threshold | `20` |
| `API_BASE_URL` | Frontend API base URL | — |

---

## 2. Common Errors and Solutions

### 2.1 HTTP 400 – `VALIDATION_ERROR`

**Symptoms:** API returns `{"error": "VALIDATION_ERROR", "statusCode": 400}` with a `errors` field listing field-level problems.

**Common causes and fixes:**

| Error field | Likely cause | Fix |
|---|---|---|
| `discountPercent` | Value outside 0–100 | Send a number between 0 and 100 |
| `price` / `costInsumos` etc. | Negative or missing | All cost fields must be non-negative numbers |
| `productId` | Product does not exist in DynamoDB | Create the product first via `POST /api/products` |
| `promotionType` | Unsupported value | Allowed: `simple_discount`, `2x1`, `combo`, `target_margin`, `commission_change` |

**Check the validation logic:** `backend/src/lib/validation.js`

---

### 2.2 HTTP 404 – `PRODUCT_NOT_FOUND`

**Symptoms:** `{"error": "PRODUCT_NOT_FOUND", "statusCode": 404}`

**Diagnosis:**
```bash
# Verify the product exists in DynamoDB
aws dynamodb get-item \
  --table-name marginwise-products-mvp \
  --key '{"productId": {"S": "YOUR_PRODUCT_ID"}}' \
  --region YOUR_REGION
```

**Fix:** Load demo data or create the product:
```bash
bash scripts/load-test-data.sh
```

---

### 2.3 HTTP 409 – Duplicate product on `POST /api/products`

**Symptoms:** `{"error": "PRODUCT_ALREADY_EXISTS", "statusCode": 409}`

**Fix:** Use a different `productId`, or delete the existing item first (use caution in production):
```bash
aws dynamodb delete-item \
  --table-name marginwise-products-mvp \
  --key '{"productId": {"S": "YOUR_PRODUCT_ID"}}' \
  --region YOUR_REGION
```

---

### 2.4 HTTP 503 – `BEDROCK_ERROR` / `BEDROCK_TIMEOUT` / `BEDROCK_UNAVAILABLE`

**Symptoms:** `interpretScenario` or `explainResult` returns 503 or 504.

| Error code | Meaning | Action |
|---|---|---|
| `BEDROCK_TIMEOUT` | Bedrock did not respond within 30 s | Check Bedrock service health; retry; consider increasing Lambda timeout |
| `BEDROCK_THROTTLED` | Request rate exceeded | The client retries 3 times (1 s, 4 s, 8 s); if still failing, reduce request rate |
| `BEDROCK_MODEL_NOT_FOUND` | Model ID is wrong or not enabled | Verify `BEDROCK_MODEL_ID` env var and that model access is granted in Bedrock console |
| `BEDROCK_UNAVAILABLE` | All 3 retry attempts failed | Check AWS Service Health Dashboard for Bedrock in your region |
| `RESPONSE_PARSE_ERROR` | Bedrock returned malformed JSON | Check prompt version in `backend/src/lib/prompts.js`; test manually (see Section 5) |

**Verify model access:**
```bash
aws bedrock list-foundation-models \
  --region YOUR_REGION \
  --query "modelSummaries[?modelId=='anthropic.claude-3-haiku-20240307-v1:0']"
```

**Important:** The application degrades gracefully when Bedrock is unavailable. Calculation endpoints (`calculateMargin`, `simulatePromotion`) work without Bedrock. Only `interpretScenario` and `explainResult` require it.

---

### 2.5 HTTP 503 – `DYNAMODB_ERROR`

**Symptoms:** Any endpoint returns `{"error": "DYNAMODB_ERROR", "statusCode": 503}`

**Diagnosis:**
```bash
# Check table status
aws dynamodb describe-table \
  --table-name marginwise-products-mvp \
  --region YOUR_REGION \
  --query "Table.TableStatus"

# Check for throttling in the last hour
aws cloudwatch get-metric-statistics \
  --namespace AWS/DynamoDB \
  --metric-name UserErrors \
  --dimensions Name=TableName,Value=marginwise-products-mvp \
  --start-time $(date -u -d '1 hour ago' +%Y-%m-%dT%H:%M:%SZ) \
  --end-time $(date -u +%Y-%m-%dT%H:%M:%SZ) \
  --period 300 \
  --statistics Sum \
  --region YOUR_REGION
```

**Common fix:** Tables use PAY_PER_REQUEST billing (on-demand), so capacity throttling is rare. If the table status is not `ACTIVE`, wait for it to become active or check for a failed CloudFormation update.

---

### 2.6 HTTP 500 – `INTERNAL_ERROR`

**Symptoms:** Unexpected server error. The response body shows `INTERNAL_ERROR`.

**Steps:**
1. Find the request ID from the response headers (`X-Request-ID` or the API Gateway `x-amzn-RequestId` header).
2. Search CloudWatch Logs for that request ID (see Section 3).
3. The structured log entry will show the error `code` and `statusCode`. Do not expose raw stack traces to clients.

---

### 2.7 CORS errors (browser console)

**Symptoms:** Browser blocks requests with `Access-Control-Allow-Origin` error.

**Diagnosis:** Check that `FRONTEND_URL` matches the exact origin the browser is using (scheme + host + port, no trailing slash).

**Fix:**
```bash
# Redeploy with the correct frontend URL
sam deploy \
  --parameter-overrides FrontendUrl=https://your-frontend-domain.com \
  --no-confirm-changeset \
  --stack-name marginwise-mvp \
  --region YOUR_REGION
```

---

### 2.8 Lambda cold starts

**Symptoms:** First request after a period of inactivity takes 2–5 seconds.

**Fix:** Enable Lambda Provisioned Concurrency for latency-sensitive functions, or accept cold starts as a trade-off in a low-traffic MVP. See Section 7 for scaling.

---

## 3. CloudWatch Log Inspection

All Lambda functions emit structured JSON logs. Logs are retained for 30 days.

### Log group names

```
/aws/lambda/marginwise-list-products-{env}
/aws/lambda/marginwise-create-product-{env}
/aws/lambda/marginwise-calculate-margin-{env}
/aws/lambda/marginwise-simulate-promotion-{env}
/aws/lambda/marginwise-interpret-scenario-{env}
/aws/lambda/marginwise-explain-result-{env}
```

### View recent logs for a function

```bash
# Tail logs in real time (requires AWS CLI v2)
aws logs tail /aws/lambda/marginwise-calculate-margin-dev \
  --follow \
  --region YOUR_REGION

# Retrieve last 50 log events
aws logs get-log-events \
  --log-group-name /aws/lambda/marginwise-calculate-margin-dev \
  --log-stream-name $(aws logs describe-log-streams \
    --log-group-name /aws/lambda/marginwise-calculate-margin-dev \
    --order-by LastEventTime \
    --descending \
    --max-items 1 \
    --query "logStreams[0].logStreamName" \
    --output text \
    --region YOUR_REGION) \
  --limit 50 \
  --region YOUR_REGION
```

### CloudWatch Logs Insights queries

**Find all errors in the last hour:**
```
fields @timestamp, handler, event, requestId, code, statusCode
| filter level = "error"
| sort @timestamp desc
| limit 50
```

**Find errors for a specific request ID:**
```
fields @timestamp, handler, event, code, statusCode
| filter requestId = "YOUR-REQUEST-ID"
| sort @timestamp asc
```

**Count errors by code (last 24 hours):**
```
fields code
| filter level = "error"
| stats count(*) as errorCount by code
| sort errorCount desc
```

**Find Bedrock performance metrics:**
```
fields @timestamp, requestId, latencyMs, tokensUsed, attempt, status, errorCode
| filter type = "BEDROCK_PERFORMANCE_METRIC"
| sort @timestamp desc
| limit 100
```

**Find high-latency Bedrock calls:**
```
fields @timestamp, requestId, latencyMs
| filter type = "BEDROCK_HIGH_LATENCY"
| sort latencyMs desc
```

**Run a Logs Insights query from the CLI:**
```bash
aws logs start-query \
  --log-group-name /aws/lambda/marginwise-interpret-scenario-dev \
  --start-time $(date -d '1 hour ago' +%s) \
  --end-time $(date +%s) \
  --query-string 'fields @timestamp, handler, code, statusCode | filter level = "error" | sort @timestamp desc | limit 20' \
  --region YOUR_REGION

# Then retrieve results (use the queryId returned above)
aws logs get-query-results \
  --query-id YOUR_QUERY_ID \
  --region YOUR_REGION
```

### What is NOT logged (by policy)

The logging policy in `backend/src/lib/errorHandler.js` explicitly prohibits logging:
- Product prices, costs, profit, or margin values
- Full natural language query text
- Complete scenario parameters
- DynamoDB item payloads or Bedrock prompt/response content

If you need to debug a calculation, reproduce it locally using the unit test suite or the SAM local emulator.

---

## 4. DynamoDB Query Tools

### Scan the products table

```bash
aws dynamodb scan \
  --table-name marginwise-products-mvp \
  --region YOUR_REGION
```

### Get a specific product

```bash
aws dynamodb get-item \
  --table-name marginwise-products-mvp \
  --key '{"productId": {"S": "cafe_mediano"}}' \
  --region YOUR_REGION
```

### List all products (projected attributes only)

```bash
aws dynamodb scan \
  --table-name marginwise-products-mvp \
  --projection-expression "productId, #n, price" \
  --expression-attribute-names '{"#n": "name"}' \
  --region YOUR_REGION
```

### Check demo data is loaded

```bash
# Should return 3 items for the coffee shop demo
aws dynamodb scan \
  --table-name marginwise-products-mvp \
  --select COUNT \
  --region YOUR_REGION
```

### Query the config table

```bash
# Get all config entries
aws dynamodb scan \
  --table-name marginwise-config-mvp \
  --region YOUR_REGION

# Get a specific config key
aws dynamodb get-item \
  --table-name marginwise-config-mvp \
  --key '{"configKey": {"S": "rentability_thresholds"}}' \
  --region YOUR_REGION
```

### Inspect scenario TTL items

Scenario items expire automatically after 30 days via the `expiresAt` attribute (Unix epoch seconds).

```bash
# Check a scenario item and its TTL
aws dynamodb get-item \
  --table-name marginwise-scenarios-mvp \
  --key '{"scenarioId": {"S": "YOUR_SCENARIO_ID"}}' \
  --region YOUR_REGION

# Count all active scenarios
aws dynamodb scan \
  --table-name marginwise-scenarios-mvp \
  --select COUNT \
  --region YOUR_REGION
```

### Write a test product manually

```bash
aws dynamodb put-item \
  --table-name marginwise-products-mvp \
  --item '{
    "productId": {"S": "test_product"},
    "name": {"S": "Test Product"},
    "price": {"N": "1000"},
    "costInsumos": {"N": "300"},
    "costEmpaque": {"N": "50"},
    "costOperativo": {"N": "150"},
    "commissionPercent": {"N": "0"},
    "commissionFixed": {"N": "0"},
    "currency": {"S": "ARS"}
  }' \
  --region YOUR_REGION
```

### Delete a test item

```bash
aws dynamodb delete-item \
  --table-name marginwise-products-mvp \
  --key '{"productId": {"S": "test_product"}}' \
  --region YOUR_REGION
```

---

## 5. Bedrock Testing (Manual Query)

Use these steps to verify Bedrock connectivity and prompt behavior without going through the full API stack.

### 5.1 Verify model access

```bash
# List available Claude models
aws bedrock list-foundation-models \
  --by-provider anthropic \
  --region YOUR_REGION \
  --query "modelSummaries[*].{id: modelId, name: modelName}"
```

### 5.2 Test `interpretScenario` prompt directly

Create a file `test-interpret.json`:

```json
{
  "modelId": "anthropic.claude-3-haiku-20240307-v1:0",
  "contentType": "application/json",
  "accept": "application/json",
  "body": "{\"model\":\"anthropic.claude-3-haiku-20240307-v1:0\",\"max_tokens\":1024,\"system\":\"You are a pricing scenario interpreter. Extract structured parameters from natural language queries about price simulations. Always respond with valid JSON only.\",\"messages\":[{\"role\":\"user\",\"content\":\"What happens to my margin on café mediano if I apply a 20% discount?\"}]}"
}
```

```bash
aws bedrock-runtime invoke-model \
  --cli-binary-format raw-in-base64-out \
  --body file://test-interpret.json \
  --cli-input-json file://test-interpret.json \
  --region YOUR_REGION \
  response-output.json

cat response-output.json
```

### 5.3 Test via the Lambda function directly

```bash
# Invoke the interpret scenario function with a test payload
aws lambda invoke \
  --function-name marginwise-interpret-scenario-dev \
  --payload '{"body": "{\"query\": \"What is my margin for cafe_mediano with a 10% discount?\"}"}' \
  --cli-binary-format raw-in-base64-out \
  --region YOUR_REGION \
  lambda-response.json

cat lambda-response.json
```

### 5.4 Test via the API endpoint

```bash
# Replace with your actual API Gateway URL (from SAM deploy output or CloudFormation stack outputs)
API_URL=$(aws cloudformation describe-stacks \
  --stack-name marginwise-mvp \
  --query "Stacks[0].Outputs[?OutputKey=='ApiEndpoint'].OutputValue" \
  --output text \
  --region YOUR_REGION)

curl -s -X POST "$API_URL/api/query/interpret" \
  -H "Content-Type: application/json" \
  -d '{"query": "What is my margin for cafe_mediano with a 10% discount?"}' | jq .
```

### 5.5 Expected response shape for `interpretScenario`

```json
{
  "intent": "simulate_discount",
  "confidence": 0.95,
  "clarificationNeeded": false,
  "clarificationPrompts": [],
  "extractedParameters": {
    "productId": "cafe_mediano",
    "discountPercent": 10
  }
}
```

If confidence is below `0.8` (the `BEDROCK_CONFIDENCE_THRESHOLD` in `constants.js`), the UI will ask for clarification.

### 5.6 Test SAM locally (without AWS)

```bash
cd backend
sam local start-api --port 3001

# In another terminal
curl -s -X POST http://localhost:3001/api/scenarios/discount \
  -H "Content-Type: application/json" \
  -d '{"productId": "cafe_mediano", "discountPercent": 20}' | jq .
```

> **Note:** SAM local cannot call real Bedrock. The `interpretScenario` and `explainResult` endpoints will fail locally unless you mock the Bedrock client. All deterministic calculation endpoints work fully offline.

---

## 6. Performance Tuning

### 6.1 Lambda memory and timeout

Current defaults (set in `backend/template.yaml` Globals):

| Setting | Value |
|---|---|
| Memory | 512 MB |
| Timeout (most functions) | 30 s |
| Timeout (Bedrock functions) | 60 s |

**To increase memory for a specific function**, update `template.yaml` and redeploy:

```yaml
InterpretScenarioFunction:
  Properties:
    MemorySize: 1024   # increase from 512
    Timeout: 60
```

Increasing memory also increases CPU allocation and can reduce cold start duration.

### 6.2 Identifying slow invocations

```bash
# P99 duration for calculateMargin (last 1 hour)
aws cloudwatch get-metric-statistics \
  --namespace AWS/Lambda \
  --metric-name Duration \
  --dimensions Name=FunctionName,Value=marginwise-calculate-margin-dev \
  --start-time $(date -u -d '1 hour ago' +%Y-%m-%dT%H:%M:%SZ) \
  --end-time $(date -u +%Y-%m-%dT%H:%M:%SZ) \
  --period 300 \
  --extended-statistics p99 \
  --region YOUR_REGION
```

CloudWatch alarms already fire when any function's P99 duration exceeds 10,000 ms (see `template.yaml` for alarm definitions).

### 6.3 DynamoDB performance

All tables use PAY_PER_REQUEST (on-demand) billing. This scales automatically and requires no capacity planning for the MVP.

If you observe high latency on DynamoDB calls:
- Check the `ConsumedReadCapacityUnits` metric for the table.
- Ensure queries use the partition key (`productId`, `scenarioId`, `configKey`) to avoid table scans.
- For the products table, a full `Scan` is used by `listProducts` — this is acceptable for a small catalog (< 1,000 items).

```bash
# Check DynamoDB consumed capacity (last 5 minutes)
aws cloudwatch get-metric-statistics \
  --namespace AWS/DynamoDB \
  --metric-name ConsumedReadCapacityUnits \
  --dimensions Name=TableName,Value=marginwise-products-mvp \
  --start-time $(date -u -d '5 minutes ago' +%Y-%m-%dT%H:%M:%SZ) \
  --end-time $(date -u +%Y-%m-%dT%H:%M:%SZ) \
  --period 60 \
  --statistics Sum \
  --region YOUR_REGION
```

### 6.4 Bedrock latency

The Bedrock client implements exponential backoff retries (1 s, 4 s, 8 s for up to 3 attempts) and a 30-second hard timeout. High-latency calls (> 10 s) are logged as `BEDROCK_HIGH_LATENCY` in CloudWatch.

To reduce Bedrock latency:
- Prefer `claude-3-haiku` over larger models (already the default).
- Keep prompts concise; check `backend/src/lib/prompts.js` for prompt length.
- If P99 latency consistently exceeds 15 s, consider caching frequent interpretations in DynamoDB.

### 6.5 Cold start reduction

The `DependenciesLayer` Lambda Layer shares the `aws-sdk` and other packages across all functions, reducing deployment package size and cold start time.

Additional options if cold starts become a problem:
- Enable Lambda SnapStart (Node.js 18 is supported in some regions).
- Configure Provisioned Concurrency on `interpretScenario` and `explainResult`, which are the most latency-sensitive functions.

```bash
# Enable Provisioned Concurrency (requires function alias or version)
aws lambda put-provisioned-concurrency-config \
  --function-name marginwise-interpret-scenario-dev \
  --qualifier PROD \
  --provisioned-concurrent-executions 2 \
  --region YOUR_REGION
```

---

## 7. Scaling Considerations

### 7.1 Current architecture limits

| Component | MVP limit | Notes |
|---|---|---|
| Lambda concurrency | 1,000 (account default) | Shared across all functions in the account |
| DynamoDB (PAY_PER_REQUEST) | Effectively unlimited | Scales automatically; short burst delays possible |
| Bedrock | Model-dependent rate limits | Check AWS quota page for `InvokeModel` TPS |
| API Gateway | 10,000 req/s (default) | Can request increase via AWS Support |

### 7.2 Reserved concurrency

To prevent one function from consuming all account Lambda concurrency:

```bash
# Reserve 50 concurrent executions for interpretScenario
aws lambda put-function-concurrency \
  --function-name marginwise-interpret-scenario-dev \
  --reserved-concurrent-executions 50 \
  --region YOUR_REGION
```

This also protects other functions if Bedrock is slow and interpretScenario invocations pile up.

### 7.3 Scaling the product catalog

The current `listProducts` implementation does a full DynamoDB `Scan`. This is efficient for a small catalog (the MVP targets a coffee shop with ~3–50 products). If the catalog grows to thousands of items:

1. Add pagination to `listProductsHandler.js` using DynamoDB's `LastEvaluatedKey`.
2. Consider adding a DynamoDB Global Secondary Index (GSI) on `currency` or category if filtering is needed.
3. For read-heavy workloads, add DynamoDB Accelerator (DAX) in front of the products table.

### 7.4 Multi-environment promotion

The SAM template accepts an `Environment` parameter (`dev`, `staging`, `prod`). Each environment creates fully isolated resources. To deploy to production:

```bash
sam deploy \
  --stack-name marginwise-mvp-prod \
  --parameter-overrides \
    Environment=prod \
    FrontendUrl=https://your-prod-domain.com \
    BedrockModelId=anthropic.claude-3-haiku-20240307-v1:0 \
    RentabilityThresholdSafe=40 \
    RentabilityThresholdCaution=20 \
  --no-confirm-changeset \
  --region YOUR_REGION
```

### 7.5 Bedrock quotas

Check and request increases for Bedrock quotas before a traffic increase:

```bash
aws service-quotas list-service-quotas \
  --service-code bedrock \
  --region YOUR_REGION \
  --query "Quotas[*].{name: QuotaName, value: Value}"
```

---

## 8. Monitoring and Alerting Setup

### 8.1 Existing CloudWatch alarms (defined in `template.yaml`)

| Alarm name | Metric | Threshold | Action |
|---|---|---|---|
| `marginwise-lambda-errors-{env}` | Lambda `Errors` (all functions) | > 5 in 5 minutes | — |
| `marginwise-dynamodb-throttle-{env}` | DynamoDB `UserErrors` | ≥ 1 in 1 minute | — |
| `marginwise-{function}-duration-{env}` | Lambda `Duration` P99 per function | > 10,000 ms | — |

The alarms exist but have no SNS notification action configured by default. Add one after deployment (see 8.2).

### 8.2 Add SNS email notifications to alarms

```bash
# Create an SNS topic for alerts
TOPIC_ARN=$(aws sns create-topic \
  --name marginwise-alerts-dev \
  --region YOUR_REGION \
  --query TopicArn \
  --output text)

# Subscribe an email address
aws sns subscribe \
  --topic-arn "$TOPIC_ARN" \
  --protocol email \
  --notification-endpoint your-team@example.com \
  --region YOUR_REGION

# Attach the SNS topic to the Lambda error alarm
aws cloudwatch put-metric-alarm \
  --alarm-name marginwise-lambda-errors-dev \
  --alarm-actions "$TOPIC_ARN" \
  --region YOUR_REGION
```

Repeat the last command for each alarm you want to route to email.

### 8.3 CloudWatch dashboard

Create a quick operational dashboard:

```bash
aws cloudwatch put-dashboard \
  --dashboard-name MarginWise-dev \
  --dashboard-body '{
    "widgets": [
      {
        "type": "metric",
        "properties": {
          "title": "Lambda Errors",
          "metrics": [
            ["AWS/Lambda", "Errors", "FunctionName", "marginwise-calculate-margin-dev"],
            ["AWS/Lambda", "Errors", "FunctionName", "marginwise-simulate-promotion-dev"],
            ["AWS/Lambda", "Errors", "FunctionName", "marginwise-interpret-scenario-dev"],
            ["AWS/Lambda", "Errors", "FunctionName", "marginwise-explain-result-dev"]
          ],
          "period": 300,
          "stat": "Sum",
          "view": "timeSeries"
        }
      },
      {
        "type": "metric",
        "properties": {
          "title": "Lambda P99 Duration (ms)",
          "metrics": [
            ["AWS/Lambda", "Duration", "FunctionName", "marginwise-interpret-scenario-dev", {"stat": "p99"}],
            ["AWS/Lambda", "Duration", "FunctionName", "marginwise-explain-result-dev", {"stat": "p99"}]
          ],
          "period": 300,
          "view": "timeSeries"
        }
      }
    ]
  }' \
  --region YOUR_REGION
```

### 8.4 SAM CLI deployment health check

After every deployment, verify the stack completed successfully:

```bash
aws cloudformation describe-stacks \
  --stack-name marginwise-mvp \
  --query "Stacks[0].StackStatus" \
  --region YOUR_REGION
```

Expected output: `"UPDATE_COMPLETE"` or `"CREATE_COMPLETE"`.

If the status is `ROLLBACK_COMPLETE` or `UPDATE_ROLLBACK_COMPLETE`, check events:

```bash
aws cloudformation describe-stack-events \
  --stack-name marginwise-mvp \
  --query "StackEvents[?ResourceStatus=='CREATE_FAILED' || ResourceStatus=='UPDATE_FAILED'].[LogicalResourceId, ResourceStatusReason]" \
  --output table \
  --region YOUR_REGION
```

### 8.5 Smoke test after deployment

A minimal end-to-end check that all deterministic endpoints are reachable:

```bash
API_URL=$(aws cloudformation describe-stacks \
  --stack-name marginwise-mvp \
  --query "Stacks[0].Outputs[?OutputKey=='ApiEndpoint'].OutputValue" \
  --output text \
  --region YOUR_REGION)

echo "--- List products ---"
curl -sf "$API_URL/api/products" | jq '.products | length'

echo "--- Calculate margin (cafe_mediano, 20% discount) ---"
curl -sf -X POST "$API_URL/api/scenarios/discount" \
  -H "Content-Type: application/json" \
  -d '{"productId": "cafe_mediano", "discountPercent": 20}' | jq '.base.marginPercent, .scenario.marginPercent'

echo "--- Simulate 2x1 promotion ---"
curl -sf -X POST "$API_URL/api/scenarios/2x1" \
  -H "Content-Type: application/json" \
  -d '{"productId": "cafe_mediano"}' | jq '.scenario.marginPercent, .classification'
```

All three commands should return valid JSON with no error fields. If any step fails, check the CloudWatch logs for the corresponding function.

---

*Last updated: see git log for `docs/TROUBLESHOOTING.md`.*
