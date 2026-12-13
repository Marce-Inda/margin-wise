/**
 * rentabilityClassifier.test.js — backend/tests/unit
 *
 * Unit tests for classifyRentability() in rentabilityClassifier.js.
 * Covers boundary conditions and custom-threshold behaviour.
 *
 * Validates: RF-08, Req-9 AC-1, Req-9 AC-4
 */

const { classifyRentability } = require('../../src/lib/rentabilityClassifier');

const DEFAULT_THRESHOLDS = { safe: 40, caution: 20 };

describe('classifyRentability() — boundary and classification tests', () => {
  /**
   * Req-9 AC-1 / AC-4: exactly at the safe threshold (40 %) must return "profitable",
   * not "profitable_reduced_margin".
   */
  it('40% → "profitable" (at safe boundary)', () => {
    expect(classifyRentability(40, DEFAULT_THRESHOLDS)).toBe('profitable');
  });

  /**
   * Req-9 AC-1 / AC-4: exactly at the caution threshold (20 %) must return
   * "profitable_reduced_margin", not "unprofitable".
   */
  it('20% → "profitable_reduced_margin" (at caution boundary)', () => {
    expect(classifyRentability(20, DEFAULT_THRESHOLDS)).toBe('profitable_reduced_margin');
  });

  /**
   * Req-9 AC-1: one point below the caution threshold must return "unprofitable".
   */
  it('19% → "unprofitable" (just below caution boundary)', () => {
    expect(classifyRentability(19, DEFAULT_THRESHOLDS)).toBe('unprofitable');
  });

  /**
   * Req-9 AC-1: one point above the safe threshold must return "profitable".
   */
  it('41% → "profitable" (just above safe boundary)', () => {
    expect(classifyRentability(41, DEFAULT_THRESHOLDS)).toBe('profitable');
  });

  /**
   * Req-9 AC-1: one point below the safe threshold must return
   * "profitable_reduced_margin".
   */
  it('39% → "profitable_reduced_margin" (just below safe boundary)', () => {
    expect(classifyRentability(39, DEFAULT_THRESHOLDS)).toBe('profitable_reduced_margin');
  });

  /**
   * RF-08 / Req-9 AC-4: configurable thresholds must override the defaults.
   * With safe=50 and caution=25:
   *   - 50 → profitable
   *   - 49 → profitable_reduced_margin
   *   - 25 → profitable_reduced_margin (at caution boundary)
   *   - 24 → unprofitable
   */
  describe('custom thresholds (safe=50, caution=25)', () => {
    const customThresholds = { safe: 50, caution: 25 };

    it('50% → "profitable" (at custom safe boundary)', () => {
      expect(classifyRentability(50, customThresholds)).toBe('profitable');
    });

    it('49% → "profitable_reduced_margin" (just below custom safe boundary)', () => {
      expect(classifyRentability(49, customThresholds)).toBe('profitable_reduced_margin');
    });

    it('25% → "profitable_reduced_margin" (at custom caution boundary)', () => {
      expect(classifyRentability(25, customThresholds)).toBe('profitable_reduced_margin');
    });

    it('24% → "unprofitable" (just below custom caution boundary)', () => {
      expect(classifyRentability(24, customThresholds)).toBe('unprofitable');
    });
  });
});
