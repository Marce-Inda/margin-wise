# MarginWise Project Structure

## Repository Root Layout

```
margin-wise/
├── docs/                          # Product and architecture documentation
│   ├── 01-vision-y-alcance.md
│   ├── 02-requisitos-funcionales.md
│   ├── 03-arquitectura-tecnica.md
│   ├── 04-seguridad-y-uso-responsable.md
│   └── 05-demo-y-plan-de-implementacion.md
│
├── backend/                        # AWS Lambda functions and core logic
│   ├── src/
│   │   ├── handlers/              # Lambda function handlers
│   │   │   ├── listProducts.js
│   │   │   ├── createProduct.js
│   │   │   ├── calculateMargin.js
│   │   │   ├── simulatePromotion.js
│   │   │   ├── interpretScenario.js
│   │   │   └── explainResult.js
│   │   │
│   │   ├── lib/                   # Core business logic
│   │   │   ├── pricingEngine.js   # Deterministic calculations
│   │   │   ├── bedrockClient.js   # Bedrock integration
│   │   │   ├── dynamodbClient.js  # DynamoDB operations
│   │   │   ├── validation.js      # Input validation
│   │   │   └── formulas.js        # Financial formulas
│   │   │
│   │   └── config/
│   │       ├── constants.js       # App constants, thresholds
│   │       └── env.js             # Environment variable loading
│   │
│   ├── tests/                     # Unit and integration tests
│   │   ├── unit/
│   │   │   ├── pricingEngine.test.js
│   │   │   ├── validation.test.js
│   │   │   └── formulas.test.js
│   │   │
│   │   └── integration/
│   │       ├── handlers.test.js
│   │       └── bedrockIntegration.test.js
│   │
│   ├── template.yaml              # AWS SAM template (IaC)
│   ├── package.json               # Node.js dependencies
│   └── README.md                  # Backend setup and deployment guide
│
├── frontend/                       # Web application
│   ├── src/
│   │   ├── index.html             # Main page (accessible HTML5)
│   │   ├── css/
│   │   │   ├── main.css           # Responsive, accessible styles
│   │   │   └── variables.css      # Design tokens (colors, spacing)
│   │   │
│   │   ├── js/
│   │   │   ├── app.js             # Main application entry
│   │   │   ├── api.js             # API client (calls Lambda via API Gateway)
│   │   │   ├── ui.js              # DOM updates and rendering
│   │   │   ├── formatter.js       # Number formatting, currency display
│   │   │   └── accessibility.js   # A11y utilities
│   │   │
│   │   └── data/
│   │       └── sampleProducts.json # Synthetic product catalog
│   │
│   ├── tests/
│   │   ├── ui.test.js
│   │   ├── formatter.test.js
│   │   └── api.test.js
│   │
│   ├── build/                     # Build output (generated)
│   ├── package.json
│   └── README.md                  # Frontend setup and deployment guide
│
├── infra/                         # Infrastructure as Code
│   ├── terraform/                 # (Optional: if using Terraform)
│   │   ├── main.tf
│   │   ├── variables.tf
│   │   └── outputs.tf
│   │
│   └── cloudformation/            # (Optional: CloudFormation templates)
│       └── template.yaml
│
├── scripts/                        # Deployment and utility scripts
│   ├── deploy-backend.sh          # Deploys Lambda and API Gateway
│   ├── deploy-frontend.sh         # Deploys to S3/CloudFront or Amplify
│   ├── load-test-data.sh          # Loads synthetic data to DynamoDB
│   └── local-dev.sh               # Local testing setup
│
├── .github/                        # GitHub Actions CI/CD (optional)
│   └── workflows/
│       ├── backend-tests.yml
│       ├── frontend-tests.yml
│       └── deploy.yml
│
├── .kiro/                          # Kiro configuration
│   └── steering/                  # Development guidelines
│       ├── product.md
│       ├── tech.md
│       └── structure.md
│
├── README.md                       # Root project overview
├── .gitignore
├── .env.example                   # Template for environment variables
└── LICENSE
```

## Key Directories Explained

### `/docs`
Product documentation, vision, requirements, and architecture decisions. Reference material for understanding the product and design choices.

### `/backend`
AWS Lambda functions and core pricing engine. All financial calculations must be deterministic and independently testable. Keep handlers thin; move logic to `/backend/src/lib/`.

**Important**: Each Lambda handler should:
- Validate inputs
- Call the appropriate business logic
- Return structured JSON
- Include detailed error messages (but no sensitive data)

### `/frontend`
Single-page web application (HTML, CSS, JS). Must be accessible and work on mobile. No hardcoded API keys—use environment variables at build time.

**Important**: Frontend must gracefully degrade if Bedrock is unavailable. Calculations and form-based scenarios must work offline.

### `/tests`
Unit tests for formulas and validation (deterministic). Integration tests for Lambda-DynamoDB and Lambda-Bedrock flows. Frontend component and E2E tests.

### `/infra`
Infrastructure as Code (SAM, Terraform, or CloudFormation) for reproducible AWS deployment. Document all manual setup steps (e.g., IAM roles, Bedrock model access).

### `/scripts`
Bash scripts for common tasks:
- Local development setup
- Test data loading
- Backend and frontend deployment
- Monitoring setup

## Code Style & Conventions

### Naming
- **Files**: camelCase (e.g., `pricingEngine.js`, `calculateMargin.js`)
- **Functions**: camelCase (e.g., `calculateProfit()`, `validateProduct()`)
- **Constants**: UPPER_SNAKE_CASE (e.g., `MAX_DISCOUNT_PERCENT`, `SAFE_MARGIN_THRESHOLD`)
- **CSS Classes**: kebab-case (e.g., `price-input`, `result-container`)

### Financial Calculations
- Use fixed-point arithmetic or Decimal library for currency (avoid floating-point rounding errors)
- Round to 2 decimal places for display only; use precise values for calculations
- Include formula version in results for future compatibility

### Error Handling
- Lambda handlers catch errors and return structured `{ error, code, message }` responses
- Do NOT expose internal AWS errors to the frontend
- Log errors with `console.error()` for CloudWatch; include request ID

### Comments
- Document *why*, not what: explain business logic and edge cases
- Include formula references: "See RF-03: Cálculo de margen actual"
- Mark calculated fields with their formula

### Testing
- Unit tests: Test formulas with known inputs and expected outputs
- Integration tests: Test Lambda handlers and DynamoDB round-trips
- Frontend tests: Test UI rendering and API client calls (mock API responses)

## Development Workflow

1. **Local Development**
   - Backend: Use SAM CLI (`sam local start-api`) to test Lambda locally
   - Frontend: Serve from `frontend/src` with a simple HTTP server
   - Tests: Run via `npm test` in each directory

2. **Code Review**
   - All changes to business logic require manual review
   - Pricing formulas must be tested against known scenarios
   - Bedrock integration must be tested with sample inputs

3. **Deployment**
   - Backend: Deploy via `scripts/deploy-backend.sh` (uses SAM or Terraform)
   - Frontend: Deploy via `scripts/deploy-frontend.sh` to S3/Amplify
   - Load data: Run `scripts/load-test-data.sh` after first deployment

## Configuration Files

| File | Purpose |
|------|---------|
| `backend/template.yaml` | AWS SAM template for Lambda and API Gateway |
| `backend/package.json` | Node.js dependencies |
| `frontend/package.json` | Frontend build tools and dependencies |
| `.env.example` | Template showing required environment variables |

## Documentation Locations

| Type | Location |
|------|----------|
| Product vision | `/docs/01-vision-y-alcance.md` |
| Functional requirements | `/docs/02-requisitos-funcionales.md` |
| Technical architecture | `/docs/03-arquitectura-tecnica.md` |
| Security & ethics | `/docs/04-seguridad-y-uso-responsable.md` |
| Demo & deployment | `/docs/05-demo-y-plan-de-implementacion.md` |
| Backend setup | `/backend/README.md` |
| Frontend setup | `/frontend/README.md` |
| Root overview | `/README.md` |

## Git Workflow

- **Main branch**: Stable, deployable code
- **Feature branches**: `feature/name-of-feature` for new work
- **Bugfix branches**: `bugfix/name-of-bug` for fixes
- Commit messages: "Add X", "Fix Y", "Refactor Z" (clear, imperative)
- PR descriptions: Include affected component, test coverage, and deployment notes

## Dependency Management

- **Backend**: Pin exact versions in `package-lock.json` to ensure reproducibility
- **Frontend**: Same as backend
- Review transitive dependencies for security vulnerabilities before updating
- Document breaking changes in migration guides
