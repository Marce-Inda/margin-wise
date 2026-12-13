# MarginWise — Deployment Guide

> **Reference:** RNF-01 (documentation for reproducibility)

This guide walks through a complete first-time deployment of MarginWise on AWS, then covers how to load demo data, verify the deployment, roll back a failed release, and estimate operating costs.

---

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Create the S3 bucket and CloudFront distribution](#2-create-the-s3-bucket-and-cloudfront-distribution)
3. [Deploy the backend](#3-deploy-the-backend)
4. [Load demo data into DynamoDB](#4-load-demo-data-into-dynamodb)
5. [Deploy the frontend](#5-deploy-the-frontend)
6. [Verify the deployment](#6-verify-the-deployment)
7. [Rollback procedures](#7-rollback-procedures)
8. [Cost estimation](#8-cost-estimation)

---

## 1. Prerequisites

### AWS account setup

1. **Create or sign in** to an AWS account at [https://console.aws.amazon.com](https://console.aws.amazon.com).
2. **Create an IAM user** with programmatic access and the following managed policies attached (or equivalent custom policies):
   - `AWSLambda_FullAccess`
   - `AmazonAPIGatewayAdministrator`
   - `AmazonDynamoDBFullAccess`
   - `IAMFullAccess` (needed by SAM to create Lambda execution roles)
   - `AmazonS3FullAccess`
   - `CloudFrontFullAccess`
   - `AWSCloudFormationFullAccess`
3. **Configure the AWS CLI** with the credentials for that user:

   ```bash
   aws configure
   # AWS Access Key ID:     <your key>
   # AWS Secret Access Key: <your secret>
   # Default region name:   us-east-1
   # Default output format: json
   ```

4. **Enable Amazon Bedrock model access.** MarginWise uses Claude 3 Haiku for natural-language queries. In the AWS console, navigate to **Amazon Bedrock → Model access** and request access for `anthropic.claude-3-haiku-20240307-v1:0`. Access is usually granted within a few minutes. Bedrock is only available in select regions — `us-east-1` and `us-west-2` are both supported.

   > The app functions fully without Bedrock. Only the natural-language interpretation (`/api/query/interpret`) and explanation (`/api/query/explain`) endpoints require it. All pricing calculations work independently.

### Required tools

| Tool | Minimum version | Install |
|------|----------------|---------|
| Node.js | 18.x | [nodejs.org](https://nodejs.org/) |
| npm | 8.x | Bundled with Node.js |
| AWS CLI | 2.x | [aws.amazon.com/cli](https://aws.amazon.com/cli/) |
| AWS SAM CLI | 1.90+ | [docs.aws.amazon.com/serverless-application-model](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) |
| Docker | 20.x+ | [docs.docker.com/get-docker](https://docs.docker.com/get-docker/) — required by SAM for local emulation; not needed for cloud deployment |
| curl | any | Bundled with most operating systems |

Verify before continuing:

```bash
node --version            # v18.x
npm --version             # 8.x+
sam --version             # 1.90.x or later
aws sts get-caller-identity  # returns your account ID and ARN — confirms credentials
```

### Environment configuration

Copy the root template and populate the values for your environment:

```bash
cp .env.example .env
```

Key variables to set now (others have usable defaults):

| Variable | Description | Example |
|----------|-------------|---------|
| `AWS_REGION` | Region for all resources | `us-east-1` |
| `BEDROCK_MODEL_ID` | Bedrock model identifier | `anthropic.claude-3-haiku-20240307-v1:0` |
| `FRONTEND_URL` | CloudFront URL (fill in after step 2) | `https://d1234abcd.cloudfront.net` |

> `FRONTEND_URL` is used as the CORS allowed origin for the API. You can set it to `http://localhost:3000` for a first deploy and update it once CloudFront is live.

---

## 2. Create the S3 bucket and CloudFront distribution

The frontend is a set of static files served from S3 through CloudFront. Create these resources before deploying the backend so you have the CloudFront domain to pass as `FRONTEND_URL` to SAM.

### 2.1 Create the S3 bucket for frontend assets

Replace `YOUR_BUCKET_NAME` with a globally unique name (e.g. `marginwise-frontend-prod-abc123`).

```bash
aws s3 mb s3://YOUR_BUCKET_NAME --region us-east-1
```

Enable static website hosting:

```bash
aws s3 website s3://YOUR_BUCKET_NAME \
  --index-document index.html \
  --error-document index.html
```

Block all public access — CloudFront will access the bucket via an Origin Access Control policy, not via public URLs:

```bash
aws s3api put-public-access-block \
  --bucket YOUR_BUCKET_NAME \
  --public-access-block-configuration \
    "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true"
```

### 2.2 Create a CloudFront Origin Access Control

```bash
aws cloudfront create-origin-access-control \
  --origin-access-control-config '{
    "Name": "marginwise-oac",
    "Description": "OAC for MarginWise frontend bucket",
    "SigningProtocol": "sigv4",
    "SigningBehavior": "always",
    "OriginAccessControlOriginType": "s3"
  }'
```

Note the `Id` returned in the response — you will need it in the next step.

### 2.3 Create the CloudFront distribution

```bash
aws cloudfront create-distribution \
  --distribution-config '{
    "CallerReference": "marginwise-frontend-'$(date +%s)'",
    "Comment": "MarginWise frontend",
    "DefaultCacheBehavior": {
      "TargetOriginId": "marginwise-s3-origin",
      "ViewerProtocolPolicy": "redirect-to-https",
      "CachePolicyId": "658327ea-f89d-4fab-a63d-7e88639e58f6",
      "AllowedMethods": {
        "Quantity": 2,
        "Items": ["GET", "HEAD"],
        "CachedMethods": {"Quantity": 2, "Items": ["GET", "HEAD"]}
      }
    },
    "Origins": {
      "Quantity": 1,
      "Items": [{
        "Id": "marginwise-s3-origin",
        "DomainName": "YOUR_BUCKET_NAME.s3.us-east-1.amazonaws.com",
        "S3OriginConfig": {"OriginAccessIdentity": ""},
        "OriginAccessControlId": "YOUR_OAC_ID"
      }]
    },
    "DefaultRootObject": "index.html",
    "Enabled": true,
    "HttpVersion": "http2"
  }'
```

The command returns a distribution object. Note these two values:

- **`DomainName`** (e.g. `d1234abcdef.cloudfront.net`) — this is your frontend URL.
- **`Id`** (e.g. `E1234ABCDEFGH`) — the distribution ID, used for cache invalidations.

> CloudFront distributions take 5–10 minutes to deploy globally after creation.

### 2.4 Attach a bucket policy granting CloudFront access

Replace `YOUR_BUCKET_NAME`, `YOUR_DISTRIBUTION_ARN`, and `YOUR_ACCOUNT_ID`:

```bash
aws s3api put-bucket-policy --bucket YOUR_BUCKET_NAME --policy '{
  "Version": "2012-10-17",
  "Statement": [{
    "Sid": "AllowCloudFrontServicePrincipal",
    "Effect": "Allow",
    "Principal": {"Service": "cloudfront.amazonaws.com"},
    "Action": "s3:GetObject",
    "Resource": "arn:aws:s3:::YOUR_BUCKET_NAME/*",
    "Condition": {
      "StringEquals": {
        "AWS:SourceArn": "arn:aws:cloudfront::YOUR_ACCOUNT_ID:distribution/YOUR_DISTRIBUTION_ID"
      }
    }
  }]
}'
```

### 2.5 Create a separate S3 bucket for SAM deployment artifacts

SAM uploads Lambda code packages to S3 during deployment. This bucket must exist before `sam deploy`.

```bash
aws s3 mb s3://YOUR_SAM_ARTIFACTS_BUCKET --region us-east-1
```

### 2.6 Update your `.env`

Add the values you just collected:

```
S3_BUCKET_NAME=YOUR_FRONTEND_BUCKET_NAME
CLOUDFRONT_DISTRIBUTION_ID=YOUR_DISTRIBUTION_ID
FRONTEND_URL=https://YOUR_CLOUDFRONT_DOMAIN
S3_DEPLOY_BUCKET=YOUR_SAM_ARTIFACTS_BUCKET
```

---

## 3. Deploy the backend

The backend script (`scripts/deploy-backend.sh`) builds the Node.js dependencies, validates the SAM template, deploys to CloudFormation, reads the stack outputs, and writes a `.env.deployed` file that the frontend deploy script reads automatically.

### 3.1 First-time guided deploy

Use the `--guided` flag on the first deploy. SAM prompts for all parameters interactively and saves answers to `backend/samconfig.toml` for future runs.

```bash
chmod +x scripts/deploy-backend.sh
./scripts/deploy-backend.sh --guided --env dev
```

SAM will ask for:

| Prompt | Recommended value |
|--------|------------------|
| Stack name | `marginwise-dev` |
| AWS Region | `us-east-1` (or your chosen region) |
| `Environment` parameter | `dev` |
| `BedrockModelId` parameter | `anthropic.claude-3-haiku-20240307-v1:0` |
| `FrontendUrl` parameter | Your CloudFront domain from step 2 |
| `RentabilityThresholdSafe` | `40` |
| `RentabilityThresholdCaution` | `20` |
| S3 bucket for artifacts | Your SAM artifacts bucket from step 2.5 |
| Confirm changes before deploy | `y` (first time) |
| Allow SAM to create IAM roles | `y` |
| Save arguments to samconfig.toml | `y` |

SAM will display a changeset of all resources being created (Lambda functions, DynamoDB tables, IAM roles, API Gateway, CloudWatch alarms) and ask for final confirmation.

### 3.2 What gets created

The SAM template (`backend/template.yaml`) creates:

- **3 DynamoDB tables** (on-demand billing):
  - `marginwise-products-mvp` — product catalog
  - `marginwise-scenarios-mvp` — simulation history (30-day TTL)
  - `marginwise-config-mvp` — application configuration
- **6 Lambda functions** (Node.js 18.x, 512 MB, 30 s timeout; 60 s for Bedrock functions):
  - `marginwise-list-products-dev`
  - `marginwise-create-product-dev`
  - `marginwise-calculate-margin-dev`
  - `marginwise-simulate-promotion-dev`
  - `marginwise-interpret-scenario-dev`
  - `marginwise-explain-result-dev`
- **1 API Gateway REST API** (`marginwise-api-dev`) with CORS set to your `FRONTEND_URL`
- **3 IAM roles** (least-privilege per function group)
- **1 Lambda Layer** (`marginwise-dependencies-dev`) with shared Node.js modules
- **6 CloudWatch log groups** (30-day retention)
- **CloudWatch alarms** for Lambda errors, DynamoDB throttles, and P99 duration per function

### 3.3 After deployment

The script outputs the API Gateway endpoint and writes `.env.deployed`:

```
API Gateway endpoint: https://abc123def.execute-api.us-east-1.amazonaws.com/dev
```

It also runs a smoke test: `GET /api/products`. HTTP 200 means the stack is healthy.

### 3.4 Subsequent deploys

```bash
./scripts/deploy-backend.sh --env dev
```

SAM uses `backend/samconfig.toml` and only updates changed resources.

To override a parameter without editing files:

```bash
sam deploy \
  --template backend/template.yaml \
  --stack-name marginwise-dev \
  --parameter-overrides "FrontendUrl=https://your-new-domain.cloudfront.net"
```

### 3.5 Deploy to staging or production

```bash
./scripts/deploy-backend.sh --env staging
./scripts/deploy-backend.sh --env prod
```

Each environment creates a separate CloudFormation stack (`marginwise-staging`, `marginwise-prod`) and separate sets of Lambda functions, DynamoDB tables, and IAM roles. Use separate S3 frontend buckets and CloudFront distributions per environment.

---

## 4. Load demo data into DynamoDB

After the backend stack is live, populate DynamoDB with the three coffee-shop demo products and the default rentability thresholds.

```bash
chmod +x scripts/load-test-data.sh
./scripts/load-test-data.sh
```

By default, the script targets `us-east-1` and the fixed table names created by the SAM template. Override with flags if needed:

```bash
./scripts/load-test-data.sh --region eu-west-1
./scripts/load-test-data.sh --region us-east-1 --table-prefix staging-
```

### What gets loaded

**Products table (`marginwise-products-mvp`):**

| productId | Name | Price (ARS) | Base cost (ARS) | Margin |
|-----------|------|-------------|-----------------|--------|
| `cafe_mediano` | Café Mediano | 2,500 | 1,350 | 46% |
| `medialuna` | Medialuna | 1,500 | 600 | 60% |
| `cortado` | Cortado | 2,000 | 1,000 | 50% |

**Config table (`marginwise-config-mvp`):**

- `rentability_thresholds` — `{ safe: 40, caution: 20 }`

**Scenarios table (`marginwise-scenarios-mvp`):**

- Two reference test scenarios (30-day TTL — they expire automatically).

The script is idempotent: re-running it safely overwrites existing items via `put-item`. It prints a summary at the end:

```
════════════════════════════════════════
 Load summary
  Items loaded : 7
  Items failed : 0
  Verify errors: 0
════════════════════════════════════════
```

---

## 5. Deploy the frontend

The frontend deploy script builds the static assets, injects the runtime API configuration, syncs to S3, and optionally invalidates the CloudFront cache.

### 5.1 Prerequisites

Ensure `.env` or `.env.deployed` contains:

| Variable | Description |
|----------|-------------|
| `S3_BUCKET_NAME` | Frontend S3 bucket name |
| `API_BASE_URL` | API Gateway endpoint (written to `.env.deployed` by `deploy-backend.sh`) |
| `CLOUDFRONT_DISTRIBUTION_ID` | (Optional) If set, the script invalidates the cache after upload |

If you ran `deploy-backend.sh` first, `API_BASE_URL` is already in `.env.deployed` and will be picked up automatically.

### 5.2 Run the deploy script

```bash
chmod +x scripts/deploy-frontend.sh
./scripts/deploy-frontend.sh --env prod
```

### 5.3 What the script does

1. Checks prerequisites (`aws`, `node`, `npm`, `curl`).
2. Loads `.env` and `.env.deployed` — shell environment takes precedence.
3. Runs `npm install` in `frontend/`.
4. Copies `frontend/src/` to `frontend/dist/` and generates `dist/js/config.js` with the live API URL and environment name:

   ```js
   // Auto-generated — do not edit manually
   window.APP_CONFIG = {
     apiBaseUrl: "https://abc123.execute-api.us-east-1.amazonaws.com/dev",
     environment: "prod",
     version: "0.1.0"
   };
   ```

5. Injects `<script src="js/config.js">` into `dist/index.html` before the application scripts.
6. Syncs `dist/` to S3:
   - Non-HTML files: `Cache-Control: no-cache, no-store, must-revalidate`
   - HTML files: `Cache-Control: max-age=0, no-cache`
7. Invalidates the CloudFront distribution (path `/*`) if `CLOUDFRONT_DISTRIBUTION_ID` is set.
8. Performs a `GET` against the CloudFront URL and reports the HTTP status.

### 5.4 Manual upload (without the script)

```bash
# Build
npm run build --prefix frontend

# Inject config
cat > frontend/dist/js/config.js <<EOF
window.APP_CONFIG = {
  apiBaseUrl: "YOUR_API_GATEWAY_URL",
  environment: "prod",
  version: "0.1.0"
};
EOF

# Sync
aws s3 sync frontend/dist s3://YOUR_BUCKET_NAME --delete \
  --cache-control "no-cache, no-store, must-revalidate"
```

---

## 6. Verify the deployment

### 6.1 Backend health checks

The `deploy-backend.sh` script runs a smoke test automatically, but you can run these checks manually.

**List all products (confirms Lambda + DynamoDB are connected):**

```bash
API=https://abc123def.execute-api.us-east-1.amazonaws.com/dev

curl -s "${API}/api/products" | jq .
```

Expected: HTTP 200 with a JSON array containing `cafe_mediano`, `medialuna`, and `cortado`.

**Get a single product:**

```bash
curl -s "${API}/api/products/cafe_mediano" | jq .
```

**Calculate a discount margin:**

```bash
curl -s -X POST "${API}/api/scenarios/discount" \
  -H "Content-Type: application/json" \
  -d '{"productId": "cafe_mediano", "discountPercent": 20}' | jq .
```

Expected response structure:

```json
{
  "base":     { "price": 2500, "cost": 1350, "profit": 1150, "marginPercent": 46.0 },
  "scenario": { "price": 2000, "cost": 1350, "profit":  650, "marginPercent": 32.5 },
  "delta":    { "profitPerUnit": -500, "marginPoints": -13.5 },
  "classification": "profitable_reduced_margin",
  "thresholdsUsed": { "safe": 40, "caution": 20 },
  "formulaVersion": "1.0"
}
```

**Simulate a 2×1 promotion:**

```bash
curl -s -X POST "${API}/api/scenarios/2x1" \
  -H "Content-Type: application/json" \
  -d '{"productId": "medialuna"}' | jq .
```

**Simulate a combo:**

```bash
curl -s -X POST "${API}/api/scenarios/combo" \
  -H "Content-Type: application/json" \
  -d '{
    "products": [
      {"productId": "cafe_mediano", "quantity": 1},
      {"productId": "medialuna", "quantity": 2}
    ],
    "comboDiscountPercent": 10
  }' | jq .
```

**Find the price required to achieve a target margin:**

```bash
curl -s -X POST "${API}/api/scenarios/target-margin" \
  -H "Content-Type: application/json" \
  -d '{"productId": "cafe_mediano", "targetMarginPercent": 40}' | jq .
```

**Natural-language query (requires Bedrock access):**

```bash
curl -s -X POST "${API}/api/query/interpret" \
  -H "Content-Type: application/json" \
  -d '{"query": "what happens if I do a 2x1 on the medium coffee?"}' | jq .
```

### 6.2 Frontend check

Open your CloudFront URL in a browser:

```
https://YOUR_CLOUDFRONT_DOMAIN
```

Verify:

- The product selector lists Café Mediano, Medialuna, and Cortado.
- Selecting a product and running a discount simulation returns results.
- The natural-language input field is present (Bedrock) or hidden (graceful degradation if Bedrock is unavailable).

### 6.3 CloudWatch logs

Lambda logs stream to CloudWatch. To inspect them from the CLI:

```bash
# Replace FUNCTION_NAME with one of:
#   marginwise-list-products-dev
#   marginwise-calculate-margin-dev
#   marginwise-simulate-promotion-dev
#   marginwise-interpret-scenario-dev
#   marginwise-explain-result-dev

aws logs tail /aws/lambda/marginwise-list-products-dev --follow
```

Logs are structured JSON. Each record includes `requestId`, `level`, and `message`. Financial data is never logged — only error codes, durations, and API call counts.

### 6.4 DynamoDB quick scan

```bash
aws dynamodb scan \
  --table-name marginwise-products-mvp \
  --select COUNT \
  --region us-east-1
```

Expected: `"Count": 3` (or more, if you added products through the app).

---

## 7. Rollback procedures

### 7.1 Roll back the backend (CloudFormation)

CloudFormation tracks all previous stack states. To revert the backend to the last stable version:

**Option A — AWS Console:**

1. Open **CloudFormation → Stacks → marginwise-dev**.
2. Click **Stack actions → Roll back stack**.
3. Confirm the rollback.

**Option B — AWS CLI:**

```bash
aws cloudformation rollback-stack \
  --stack-name marginwise-dev \
  --region us-east-1
```

CloudFormation reverts all changed resources (Lambda code, table schema changes, IAM policies) to their previous state. DynamoDB data is not affected — only infrastructure definitions are rolled back.

If the stack is in `UPDATE_ROLLBACK_FAILED` state (a resource could not be reverted), you may need to continue rollback manually:

```bash
aws cloudformation continue-update-rollback \
  --stack-name marginwise-dev \
  --region us-east-1
```

### 7.2 Roll back the frontend

The frontend deploy uploads assets directly to S3. To revert:

1. **Re-run the deploy script** from the previous commit (check out the last stable tag or commit in git, then run `./scripts/deploy-frontend.sh`).
2. The `--delete` flag in the S3 sync means the bucket always reflects exactly what is in `frontend/dist/`. Re-syncing from an older build restores the previous state.

If you need to revert to a specific previous state without a re-deploy, restore from a versioned S3 bucket (enable S3 versioning before your first deploy to have this option):

```bash
aws s3api put-bucket-versioning \
  --bucket YOUR_BUCKET_NAME \
  --versioning-configuration Status=Enabled
```

With versioning enabled, you can restore any file to a previous version through the AWS Console or CLI.

### 7.3 Delete a failed or test stack

To tear down a full environment completely:

```bash
# This deletes all Lambda functions, DynamoDB tables, IAM roles, and API Gateway
# for the named stack. Data in DynamoDB will be permanently deleted.
aws cloudformation delete-stack \
  --stack-name marginwise-dev \
  --region us-east-1

# Monitor deletion
aws cloudformation describe-stacks \
  --stack-name marginwise-dev \
  --query "Stacks[0].StackStatus"
```

> **Warning:** Deleting the stack deletes all DynamoDB data permanently. Export data first if needed:
>
> ```bash
> aws dynamodb scan --table-name marginwise-products-mvp > products-backup.json
> ```

---

## 8. Cost estimation

All costs are approximate and based on AWS us-east-1 pricing at time of writing. Actual costs depend on usage volume.

### MVP demo scenario (low traffic — < 1,000 simulations/month)

| Service | Usage assumption | Estimated monthly cost |
|---------|-----------------|----------------------|
| **AWS Lambda** | 1,000 invocations × 512 MB × avg 500 ms | ~$0.00 (free tier: 1M req + 400,000 GB-s/month) |
| **API Gateway** | 1,000 REST API calls | ~$0.00 (free tier: 1M calls/month for 12 months) |
| **DynamoDB** | On-demand; < 1 GB storage, low RCU/WCU | ~$0.00 (free tier: 25 GB storage, 25 WCU, 25 RCU perpetual) |
| **Amazon Bedrock** | 100 natural-language queries × ~500 input tokens + ~200 output tokens (Claude 3 Haiku) | ~$0.02 |
| **S3** (frontend assets) | < 10 MB storage, < 1,000 GET requests | ~$0.00 (free tier: 5 GB storage, 20,000 GET) |
| **CloudFront** | < 1 GB data transfer, < 10,000 requests | ~$0.00 (free tier: 1 TB transfer, 10M requests/month for 12 months) |
| **CloudWatch Logs** | 6 log groups × minimal data | ~$0.00 (free tier: 5 GB ingestion/month) |
| **Total** | | **< $0.10/month** |

### Light production scenario (10,000 simulations/month)

| Service | Usage assumption | Estimated monthly cost |
|---------|-----------------|----------------------|
| **Lambda** | 60,000 invocations (avg 6 per simulation), 512 MB, avg 300 ms | ~$0.00 (within free tier) |
| **API Gateway** | 60,000 calls | ~$0.21 |
| **DynamoDB** | On-demand; 60,000 reads, 10,000 writes, 1 GB storage | ~$0.10 |
| **Bedrock** | 1,000 queries × ~700 total tokens (Claude 3 Haiku: $0.00025/1K input, $0.00125/1K output) | ~$0.09 |
| **S3** | < 50 MB storage, 10,000 requests | ~$0.01 |
| **CloudFront** | 1 GB transfer, 50,000 requests | ~$0.09 |
| **CloudWatch** | Log ingestion ~100 MB | ~$0.05 |
| **Total** | | **~$0.55/month** |

### Cost controls

- **DynamoDB on-demand billing** means you pay only for actual reads and writes — no capacity planning needed for the MVP.
- **Lambda scales to zero** between requests; there is no idle cost.
- **CloudWatch log retention** is set to 30 days in `template.yaml` to prevent log storage accumulation.
- **Bedrock costs** are the only meaningful variable cost at higher usage; monitor via CloudWatch metrics (`bedrock:InvokeModel` count per function). If Bedrock is unavailable or too costly, the app continues to work for all deterministic calculations.
- Set up a **CloudWatch billing alarm** to be notified if costs exceed a threshold:

  ```bash
  aws cloudwatch put-metric-alarm \
    --alarm-name marginwise-cost-alert \
    --alarm-description "Alert if estimated charges exceed $5" \
    --metric-name EstimatedCharges \
    --namespace AWS/Billing \
    --statistic Maximum \
    --period 86400 \
    --evaluation-periods 1 \
    --threshold 5 \
    --comparison-operator GreaterThanThreshold \
    --dimensions Name=Currency,Value=USD \
    --alarm-actions arn:aws:sns:us-east-1:YOUR_ACCOUNT_ID:YOUR_SNS_TOPIC
  ```

  Billing metrics are only available in `us-east-1`, regardless of where your resources run.

---

## Quick-reference: deployment sequence

```
1. aws configure                              # set credentials and region
2. Enable Bedrock model access in console     # one-time, manual step
3. Create S3 bucket for frontend              # step 2.1
4. Create CloudFront distribution             # steps 2.2–2.4
5. Create S3 bucket for SAM artifacts         # step 2.5
6. Update .env with bucket names and CF URL   # step 2.6
7. ./scripts/deploy-backend.sh --guided       # step 3 — creates all AWS resources
8. ./scripts/load-test-data.sh                # step 4 — loads demo products
9. ./scripts/deploy-frontend.sh --env prod    # step 5 — uploads frontend
10. curl $API/api/products                    # step 6 — verify
```

---

## Further reading

- [Backend README](../backend/README.md) — local development, API reference, formula documentation
- [Frontend README](../frontend/README.md) — local development, accessibility testing
- [Technical architecture](03-arquitectura-tecnica.md)
- [Security and responsible use](04-seguridad-y-uso-responsable.md)
- [Functional requirements](02-requisitos-funcionales.md)
