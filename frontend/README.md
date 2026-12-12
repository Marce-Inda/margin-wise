# MarginWise Frontend

Frontend web application for MarginWise - a price and promotion simulator for small businesses.

## Overview

This is a responsive, accessible web interface for simulating pricing scenarios and promotion calculations. The frontend communicates with AWS Lambda functions via API Gateway to perform deterministic margin and profitability calculations.

## Features

- **Product Selection**: Choose from available products with pricing and cost information
- **Scenario Simulation**: Test pricing scenarios including:
  - Percentage discounts
  - 2x1 promotions
  - Combo offers
  - Target margin calculations
- **Natural Language Queries**: Ask questions in everyday language (powered by Bedrock)
- **Real-time Calculations**: See profit and margin impacts instantly
- **Accessibility**: WCAG 2.1 AA compliant interface
- **Responsive Design**: Works on mobile, tablet, and desktop

## Project Structure

```
frontend/
├── src/
│   ├── index.html          # Main HTML file
│   ├── css/
│   │   ├── variables.css   # Design tokens and CSS custom properties
│   │   ├── main.css        # Main component styles
│   │   └── accessibility.css # Accessibility utilities
│   ├── js/
│   │   ├── app.js          # Main application entry point
│   │   ├── api.js          # API client for Lambda endpoints
│   │   ├── ui.js           # DOM rendering and UI controller
│   │   ├── formatter.js    # Number and currency formatting
│   │   └── accessibility.js # Accessibility utilities
│   └── data/
│       └── products.json   # Fallback product data
├── tests/
│   ├── api.test.js
│   ├── formatter.test.js
│   └── ui.test.js
├── package.json
├── .gitignore
├── .env.example
└── README.md
```

## Development

### Prerequisites

- Node.js 18+ (or Python 3 for simple HTTP server)
- npm or yarn

### Local Development Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Start development server**:
   ```bash
   npm run dev
   ```
   
   This starts a simple HTTP server on `http://localhost:8000`. The frontend will load from `frontend/src/`.

3. **Configure API endpoint**:
   - Create a `.env` file based on `.env.example`
   - Set `VITE_API_BASE_URL` to your Lambda API Gateway endpoint
   - Example: `VITE_API_BASE_URL=https://abc123.execute-api.us-east-1.amazonaws.com`

4. **Open in browser**:
   Navigate to `http://localhost:8000` and you should see the MarginWise interface.

### Testing

Run the test suite:
```bash
npm test
```

Run tests in watch mode:
```bash
npm test:watch
```

Test files follow the `*.test.js` naming convention and are located in the `tests/` directory.

### Building for Production

Create an optimized build:
```bash
npm run build
```

This generates a `dist/` directory with all assets ready for deployment.

## Deployment

### Prerequisites

- AWS account with S3 bucket and CloudFront distribution configured
- AWS CLI configured with appropriate credentials

### Deploy to Production

1. **Build the frontend**:
   ```bash
   npm run build
   ```

2. **Deploy to S3**:
   ```bash
   scripts/deploy-frontend.sh
   ```

   This script:
   - Builds the frontend
   - Syncs files to S3
   - Invalidates CloudFront cache
   - Verifies deployment

   The script uses environment variables from `.env.deployed` or accepts parameters.

## Accessibility

This application is designed to be fully accessible and compliant with WCAG 2.1 AA standards.

### Testing Accessibility

1. **Keyboard Navigation**:
   - Use Tab and Shift+Tab to navigate all controls
   - Use Enter to activate buttons
   - Use Escape to close modals

2. **Screen Reader Testing**:
   - Test with NVDA (Windows), JAWS (Windows), or VoiceOver (macOS)
   - Verify that all labels and form controls are properly announced
   - Check that dynamic updates use `aria-live` regions

3. **Color Contrast**:
   - Use an automated tool (e.g., axe DevTools, WAVE)
   - Verify all text has contrast ratio ≥ 4.5:1
   - Verify focus indicators are clearly visible

4. **Zoom Testing**:
   - Zoom to 200% and verify layout doesn't break
   - Confirm no horizontal scrolling for text content

### Accessibility Features

- Semantic HTML with proper heading hierarchy
- Visible focus indicators on all interactive elements
- Keyboard-accessible form controls
- Screen reader announcements for dynamic updates
- Color-independent indicators (icons with text labels)
- Touch-friendly control sizes (minimum 44×44 pixels)
- Support for text resizing and zoom

## API Integration

The frontend communicates with the backend via REST API endpoints:

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/api/products` | GET | List available products |
| `/api/products/{id}` | GET | Get single product details |
| `/api/scenarios/discount` | POST | Simulate percentage discount |
| `/api/scenarios/2x1` | POST | Simulate 2x1 promotion |
| `/api/scenarios/combo` | POST | Simulate combo offer |
| `/api/scenarios/target-margin` | POST | Calculate price for target margin |
| `/api/query/interpret` | POST | Interpret natural language query |
| `/api/query/explain` | POST | Generate explanation for results |

See the backend documentation for detailed API contracts.

## Configuration

### Environment Variables

Create a `.env` file based on `.env.example`:

```env
VITE_API_BASE_URL=https://your-api-gateway-endpoint.com
VITE_DEBUG=false
```

- `VITE_API_BASE_URL`: Your Lambda API Gateway endpoint (required)
- `VITE_DEBUG`: Enable debug logging (optional, default: false)

### Fallback Product Data

If the backend is unavailable, the application loads demo products from `src/data/products.json`. This ensures the calculator remains functional even if the API is down.

## Browser Support

- Chrome/Edge 90+
- Firefox 88+
- Safari 14+
- Mobile browsers (iOS Safari 14+, Android Chrome 90+)

## Performance

- Initial load time: < 2 seconds (target)
- API response time: < 500ms (excluding Bedrock explanation)
- Fully responsive and functional on slow networks (3G+)

## Troubleshooting

### API Connection Issues

1. **Verify endpoint URL**: Check `VITE_API_BASE_URL` in `.env`
2. **Check CORS**: Ensure the backend API Gateway has CORS enabled for your frontend URL
3. **Review browser console**: Look for detailed error messages
4. **Check CloudWatch logs**: Review Lambda function logs in AWS console

### Display Issues

1. **Layout broken on mobile**: Clear browser cache and reload
2. **Font sizes too small**: Verify CSS variables are loading correctly
3. **Colors hard to see**: Check color contrast in browser DevTools

### Form Submission Issues

1. **Query not being interpreted**: Verify Bedrock service is available in your region
2. **Fallback form not appearing**: Check browser console for errors; fallback should activate automatically if Bedrock fails

## Contributing

(Guidelines for contributing will be added in future versions)

## License

MIT

## Support

For issues or questions, please refer to the main project documentation in the repository root.
