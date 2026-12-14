'use strict';

/**
 * Unit tests for prompts.js exports.
 *
 * Requirements: 1.1, 1.3
 */

const {
  ALLOWED_INTENTS,
  ALLOWED_PROMOTION_TYPES,
  CONFIDENCE_THRESHOLD,
  PROMPT_VERSION,
  INTERPRET_QUERY_SYSTEM_PROMPT,
  EXPLAIN_RESULT_SYSTEM_PROMPT,
  COMPARE_SCENARIOS_SYSTEM_PROMPT
} = require('../../src/lib/prompts');

describe('PROMPT_VERSION', () => {
  test('is 2.2.0', () => {
    expect(PROMPT_VERSION).toBe('2.2.0');
  });
});

describe('CONFIDENCE_THRESHOLD', () => {
  test('is 0.80', () => {
    expect(CONFIDENCE_THRESHOLD).toBe(0.80);
  });
});

describe('ALLOWED_INTENTS', () => {
  test('every value is a non-empty string', () => {
    expect(ALLOWED_INTENTS.length).toBeGreaterThan(0);
    ALLOWED_INTENTS.forEach((intent) => {
      expect(typeof intent).toBe('string');
      expect(intent.trim().length).toBeGreaterThan(0);
    });
  });

  test('contains out_of_scope', () => {
    expect(ALLOWED_INTENTS).toContain('out_of_scope');
  });

  test('contains help', () => {
    expect(ALLOWED_INTENTS).toContain('help');
  });

  test('does not contain removed value simulate_commission_change', () => {
    expect(ALLOWED_INTENTS).not.toContain('simulate_commission_change');
  });

  test('does not contain removed value simulate_promotion', () => {
    expect(ALLOWED_INTENTS).not.toContain('simulate_promotion');
  });

  test('matches the expected catalog exactly', () => {
    expect(ALLOWED_INTENTS).toEqual([
      'simulate_discount',
      'simulate_two_for_one',
      'simulate_combo',
      'calculate_target_price',
      'calculate_volume',
      'compare_scenarios',
      'explain_result',
      'list_products',
      'help',
      'out_of_scope'
    ]);
  });
});

describe('COMPARE_SCENARIOS_SYSTEM_PROMPT', () => {
  test('is exported', () => {
    expect(COMPARE_SCENARIOS_SYSTEM_PROMPT).toBeDefined();
  });

  test('is a string (may be empty)', () => {
    expect(typeof COMPARE_SCENARIOS_SYSTEM_PROMPT).toBe('string');
  });
});

describe('guardrail wording', () => {
  test('INTERPRET_QUERY_SYSTEM_PROMPT contains guardrail text', () => {
    // The prompt has a "## Guardrails" section with "MUST NEVER" or "promise" language
    expect(INTERPRET_QUERY_SYSTEM_PROMPT).toMatch(/MUST NEVER|promise|tax/i);
  });

  test('EXPLAIN_RESULT_SYSTEM_PROMPT contains guardrail text', () => {
    // The prompt has a "## Guardrails — YOU MUST NEVER:" section
    expect(EXPLAIN_RESULT_SYSTEM_PROMPT).toMatch(/MUST NEVER|promise|tax/i);
  });
});
