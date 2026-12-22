import { describe, expect, it } from 'vitest';
import { rowsThatFit } from '@/lib/utils/tileFill';

describe('rowsThatFit', () => {
  it('counts whole rows, never more than there are', () => {
    expect(rowsThatFit(100, 36, 9)).toBe(2);
    expect(rowsThatFit(400, 36, 5)).toBe(5);
  });

  it('forgives half a pixel of rounding and no more', () => {
    expect(rowsThatFit(71.6, 36, 9)).toBe(2);
    expect(rowsThatFit(71.4, 36, 9)).toBe(1);
  });

  it('is zero with no room, a negative one or an unmeasured row', () => {
    expect(rowsThatFit(0, 36, 9)).toBe(0);
    expect(rowsThatFit(-20, 36, 9)).toBe(0);
    expect(rowsThatFit(100, 0, 9)).toBe(0);
    expect(rowsThatFit(Number.NaN, 36, 9)).toBe(0);
  });
});
