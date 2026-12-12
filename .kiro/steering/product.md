# MarginWise Product

## Overview

MarginWise is a price and promotion simulator for small businesses. It allows users to load products with costs and commissions, test scenarios in natural language, and determine whether a promotion maintains profitability.

## Core Value Proposition

Help small business owners evaluate prices and promotions before publishing them. Users can:
- Load products and costs
- Calculate real margins with a deterministic formula
- Test discounts, promotions, and commission changes
- Compare scenarios
- Identify when a promotion reduces profit too much
- Get clear explanations in everyday language

## Key Principle

**The app calculates exact financial results; AI explains and helps interpret them.**

The AI (Bedrock) must never invent prices or perform critical financial calculations. All calculations are deterministic and must be verifiable by the user.

## MVP Scope

- Web application deployed on AWS
- Synthetic data for a coffee shop demo (3 example products)
- Product catalog with pricing and costs
- Discount and promotion simulations (percentage, 2x1, combos)
- Scenario comparisons
- Natural language query interpretation
- Clear results: price, cost, profit, margin percentage
- Rentability classification (profitable, reduced margin, unprofitable)
- Accessibility-compliant interface

## User

Primary user: Small business owner or manager (café, corner store, food business, workshop)

## Target Question

**"If I apply this promotion, will I still make money? How much per sale?"**

## Out of Scope

- Real bank/payment connections
- Invoice generation
- Investment recommendations
- Tax declarations
- Replacing an accountant
- Automatic price updates on external channels
- CSV import, sales history, inventory (future versions)
