import { describe, expect, it } from 'vitest';
import { driftGridStep } from '@/lib/utils/accumuloSummary';

// AR1: the smallest step of 1, 2, 5, 10, 20, 25, 50 with floor(span / step) + 1 <= 6 grid lines.
// Worked by hand: span 100 → step 10 gives 11 lines, step 20 gives floor(5) + 1 = 6 → 20.
describe('driftGridStep', () => {
  it.each([
    [-50, 50, 20], // span 100: 10 → 11 lines, 20 → 6
    [-10, 20, 10], // span 30: 5 → 7 lines, 10 → 4
    [-6, 6, 5], //  span 12: 2 → 7 lines, 5 → 3
    [-3, 3, 2], //   span 6: 1 → 7 lines, 2 → 4
    [-1, 2, 1], //   span 3: 1 → 4 lines
  ])('lo %d, hi %d draws every %d points', (lo, hi, step) => {
    expect(driftGridStep(lo, hi)).toBe(step);
  });

  it('never draws more than six lines, however wide the axis', () => {
    for (const span of [1, 7, 12, 40, 99, 100, 249, 400, 1000]) {
      const step = driftGridStep(0, span);
      expect(Math.floor(span / step) + 1).toBeLessThanOrEqual(6);
    }
  });
});
