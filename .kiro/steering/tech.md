# MarginWise Technology Stack

## AWS Services

### Core Compute & API
- **AWS Lambda**: Deterministic pricing engine, validation, formula execution
- **Amazon API Gateway**: HTTPS endpoints for products, simulations, natural language queries
- **Amazon Bedrock**: Intent interpretation and result explanation (Claude model)

### Data & Storage
- **Amazon DynamoDB**: Product data, synthetic test scenarios, demo state
- **Amazon S3**: Frontend static assets
- **Amazon CloudFront**: Content delivery for frontend

### Frontend Deployment
- **AWS Amplify Hosting** or **S3 + CloudFront**: Web application hosting

### Monitoring
- **Amazon CloudWatch**: Logs, metrics, error tracking (do NOT log sensitive business data)

## Frontend Stack

The frontend must be:
- Accessible (WCAG compliant)
- Responsive and mobile-friendly
- Pure static assets (HTML, CSS, JavaScript) or modern SPA framework
- No hardcoded credentials

## Lambda Functions (Suggested Breakdown)

| Function | Purpose | Deterministic |
|----------|---------|---|
| `listProducts` | Fetch product catalog | ✓ |
| `createProduct` | Add product for testing | ✓ |
| `calculateMargin` | Compute cost, profit, margin | ✓ |
| `simulatePromotion` | Apply discount or promotion logic | ✓ |
| `interpretScenario` | Use Bedrock to parse natural language | ✗ |
| `explainResult` | Use Bedrock to generate explanation | ✗ |

## Key Formulas (Deterministic)

```
cost_base = insumos + empaque + costo_operativo
commission = price * commission_percent + commission_fixed
cost_total = cost_base + commission
profit = price - cost_total
margin_percent = (profit / price) * 100
```

For 2x1 promotion:
```
revenue_per_operation = price_unit
cost_per_operation = cost_unit * 2
profit_operation = revenue_per_operation - cost_per_operation
margin_operation = (profit_operation / revenue_per_operation) * 100
```

## Data Format (JSON)

### Product Schema
```json
{
  "productId": "cafe_mediano",
  "name": "Café Mediano",
  "price": 2500,
  "costInsumos": 800,
  "costEmpaque": 150,
  "costOperativo": 400,
  "commissionPercent": 0,
  "commissionFixed": 0,
  "currency": "ARS"
}
```

### Scenario Interpretation
```json
{
  "intent": "simulate_discount",
  "productId": "cafe_mediano",
  "discountPercent": 20,
  "confidence": 0.94
}
```

### Result Contract
```json
{
  "base": {
    "price": 2500,
    "cost": 1350,
    "profit": 1150,
    "marginPercent": 46
  },
  "scenario": {
    "price": 2000,
    "cost": 1350,
    "profit": 650,
    "marginPercent": 32.5
  },
  "classification": "profitable_reduced_margin",
  "delta": {
    "profitPerUnit": -500,
    "marginPoints": -13.5
  },
  "formulaVersion": "1.0"
}
```

## Rentability Classification

| Classification | Criteria | Action |
|---|---|---|
| `profitable` | margin ≥ 40% | ✓ Recommended |
| `profitable_reduced_margin` | 20% ≤ margin < 40% | ⚠ Caution |
| `unprofitable` | margin < 20% | ✗ Not recommended |

Thresholds are configurable and must NOT be invented by the AI model.

## Development Principles

1. **Determinism First**: All financial calculations must be repeatable and verifiable
2. **Separation of Concerns**: 
   - Lambda handles calculation
   - Bedrock handles interpretation and explanation
3. **No Financial AI**: The model never decides prices or profit targets
4. **Clear Traceability**: Every result must show inputs, formula, and output
5. **Fail Gracefully**: If Bedrock fails, the app must work via forms and buttons
6. **IAM Least Privilege**: Each Lambda function has minimal required permissions
7. **Environment Variables**: No hardcoded credentials; use service configuration

## Deployment

### Infrastructure as Code
- Use AWS SAM (Serverless Application Model) or Terraform for reproducible deploys
- Document required environment variables
- Document manual setup steps (if any)

### Configuration
Environment variables should include:
- `BEDROCK_MODEL_ID` (e.g., claude-3-haiku or similar)
- `DYNAMODB_TABLE_NAME`
- `FRONTEND_URL` (for CORS)
- `RENTABILITY_THRESHOLDS` (JSON: `{"safe": 40, "caution": 20}`)

### Monitoring & Logs
- Enable CloudWatch for all Lambda functions
- Use structured logging (JSON)
- Do NOT log: user pricing data, complete business scenarios, or financial details
- DO log: error codes, performance metrics, API call counts

## Currency & Localization

MVP uses Argentine Pesos (ARS) as default. Currency symbol and format must be explicit in the UI. Future versions can support multi-currency.

## Accessibility Requirements

- WCAG 2.1 AA compliance minimum
- Keyboard navigation for all controls
- Color contrast ratio ≥ 4.5:1 for text
- Semantic HTML (`<label>`, `<fieldset>`, `<legend>`)
- ARIA labels where needed
- Focus indicators visible at all times
- Form error messages linked to fields
