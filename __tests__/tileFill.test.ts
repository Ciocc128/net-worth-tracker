import { describe, expect, it } from 'vitest';
import { leadingUnits, planFill } from '@/lib/utils/tileFill';

const rows = (height: number, n: number) => Array<number>(n).fill(height);

describe('planFill', () => {
  it('counts whole rows, never more than there are', () => {
    expect(planFill(100, [rows(36, 9)])).toEqual({ counts: [2], taken: 72 });
    expect(planFill(400, [rows(36, 5)])).toEqual({ counts: [5], taken: 180 });
  });

  it('forgives half a pixel of rounding and no more', () => {
    expect(planFill(71.6, [rows(36, 9)]).counts).toEqual([2]);
    expect(planFill(71.4, [rows(36, 9)]).counts).toEqual([1]);
  });

  it('is empty with no room, a negative one or an unmeasured row', () => {
    for (const room of [0, -20, Number.NaN]) expect(planFill(room, [rows(36, 9)])).toEqual({ counts: [0], taken: 0 });
    expect(planFill(100, [rows(0, 9)]).counts).toEqual([0]);
  });

  it('draws a group whole or not at all, and never skips it for a later row', () => {
    expect(planFill(140, [[50, 100, 50]])).toEqual({ counts: [1], taken: 50 });
    expect(planFill(150, [[50, 100, 50]])).toEqual({ counts: [2], taken: 150 });
  });

  it('hands to the next list what the first one leaves', () => {
    expect(planFill(140, [[50, 100], rows(40, 9)])).toEqual({ counts: [1, 2], taken: 130 });
    expect(planFill(140, [[], rows(40, 2)])).toEqual({ counts: [0, 2], taken: 80 });
  });
});

describe('leadingUnits', () => {
  it('counts rows, not units: a group at the end does not drag in what comes before it', () => {
    expect(leadingUnits([...rows(1, 18), 2], 8)).toBe(8);
    expect(leadingUnits([1, 5, 1, 1, 1], 8)).toBe(4);
    expect(leadingUnits([10, 1, 1], 8)).toBe(1);
    expect(leadingUnits([1, 1], 8)).toBe(2);
  });
});
