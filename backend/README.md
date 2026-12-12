# MarginWise Backend

AWS Lambda-based backend for MarginWise pricing and promotion simulation engine.

## Overview

This directory contains:
- **Lambda function handlers** (`src/handlers/`) - HTTP request entry points
- **Core business logic** (`src/lib/`) - Pricing formulas, validation, and integrations
- **Configuration** (`src/config/`) - Constants and environment setup
- **Tests** (`tests/`) - Unit and integration tests

## Prerequisites

- Node.js 18.x or later
- npm or yarn
- AWS CLI configured
- AWS SAM CLI (for local testing)

## Installation

```bash
npm install
```

## Development

### Local Testing with SAM

Start the local API server:

```bash
npm run start:local
```

The API will be available at `http://localhost:3000`.

### Running Tests

Run all tests:
```bash
npm test
```

Run tests in watch mode:
```bash
npm run test:watch
```

Generate coverage report:
```bash
npm run test:coverage
```

## Project Structure

```
backend/
├── src/
│   ├── handlers/              # Lambda function handlers
│   │   ├── listProducts.js
│   │   ├── createProduct.js
│   │   ├── calculateMargin.js
│   │   ├── simulatePromotion.js
│   │   ├── interpretScenario.js
│   │   └── explainResult.js
│   ├── lib/                   # Core business logic
│   │   ├── pricingEngine.js
│   │   ├── bedrockClient.js
│   │   ├── dynamodbClient.js
│   │   ├── validation.js
│   │   └── formulas.js
│   └── config/
│       ├── constants.js
│       └── env.js
├── tests/
│   ├── unit/                  # Unit tests
│   └── integration/           # Integration tests
├── template.yaml              # AWS SAM template
├── package.json
└── README.md
```

## Key Dependencies

- **@aws-sdk/client-dynamodb** - DynamoDB client for data storage
- **@aws-sdk/client-bedrock-runtime** - Bedrock integration for NLP
- **decimal.js** - Precise decimal arithmetic for financial calculations
- **jest** - Testing framework

## Environment Variables

Create a `.env` file based on `.env.example` with:

- `DYNAMODB_TABLE_NAME` - DynamoDB table for products
- `BEDROCK_MODEL_ID` - Bedrock model identifier (e.g., claude-3-haiku)
- `FRONTEND_URL` - Frontend URL for CORS configuration
- `RENTABILITY_THRESHOLDS` - JSON with safe and caution margin thresholds

## Deployment

See root project documentation for full deployment guide.

To deploy with SAM:
```bash
sam build
sam deploy --guided
```

## Documentation

For architectural details and API specifications, see `/docs/03-arquitectura-tecnica.md`.
