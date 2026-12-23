import { describe, expect, it } from 'vitest';
import { breathingShare, chooseArrangement, growSteps, MAX_TILE_AIR, planFill, rowsBesideChart } from '@/lib/utils/tileFill';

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

  it('draws a row whole or not at all, and never skips it for a later one', () => {
    expect(planFill(140, [[50, 100, 50]])).toEqual({ counts: [1], taken: 50 });
    expect(planFill(150, [[50, 100, 50]])).toEqual({ counts: [2], taken: 150 });
  });

  it('hands to the next list what the first one leaves', () => {
    expect(planFill(140, [[50, 100], rows(40, 9)])).toEqual({ counts: [1, 2], taken: 130 });
    expect(planFill(140, [[], rows(40, 2)])).toEqual({ counts: [0, 2], taken: 80 });
  });
});

describe('growSteps', () => {
  it('is whole steps up to the ceiling, and none without one', () => {
    expect(growSteps(20)).toEqual([8, 8]);
    expect(growSteps(320)).toHaveLength(40);
    expect(growSteps(0)).toEqual([]);
    expect(growSteps(-30)).toEqual([]);
  });

  it('takes what the rows before it left', () => {
    expect(planFill(100, [rows(36, 1), growSteps(320)])).toEqual({ counts: [1, 8], taken: 100 });
  });
});

describe('rowsBesideChart', () => {
  // «Le prossime rate»: the first row brings its title (36 + 32), the others are 32.
  const upcoming = [68, ...rows(32, 8)];

  it('draws none while the chart alone fills the room, less than a step apart', () => {
    expect(rowsBesideChart(333, 333, upcoming)).toEqual([]);
    expect(rowsBesideChart(340, 333, upcoming)).toEqual([]);
  });

  it('takes one row as soon as a step is left, even where the rest is shorter than the row', () => {
    // 187 px of chart may grow by 333; in a room of 387 it leaves 54, less than the 68 of a row: the chart gives way.
    const beside = rowsBesideChart(387, 333, upcoming);
    expect(beside).toEqual([68]);
    // 387 - 68 = 319: 39 steps of 8 are 312, and 7 px are left.
    expect(planFill(387, [beside, growSteps(333)])).toEqual({ counts: [1, 39], taken: 380 });
  });

  it('takes the fewest that bring the chart under its ceiling', () => {
    // 600 - 333 = 267 too many: 68 + 32 × 6 = 260 leaves 7, under a step; one row less leaves 39.
    expect(rowsBesideChart(600, 333, upcoming)).toHaveLength(7);
  });

  it('never asks for more than the rows there are, nor for a row taller than the room', () => {
    expect(rowsBesideChart(600, 333, [68])).toEqual([68]);
    expect(rowsBesideChart(60, 0, upcoming)).toEqual([]);
    expect(rowsBesideChart(0, 333, upcoming)).toEqual([]);
  });
});

describe('chooseArrangement (D-TL3)', () => {
  it('is the second only past the air a tile may hold', () => {
    expect(chooseArrangement(0, true)).toBe('first');
    expect(chooseArrangement(MAX_TILE_AIR, true)).toBe('first');
    expect(chooseArrangement(MAX_TILE_AIR + 1, true)).toBe('second');
  });

  it('stays the first with no tile to move', () => {
    expect(chooseArrangement(300, false)).toBe('first');
  });
});

describe('breathingShare', () => {
  it('gives all the air to the rows while it is under 8px each, and only 8px each past that', () => {
    expect(breathingShare(24, 5)).toBe(1); // 24 < 5 × 8
    expect(breathingShare(80, 5)).toBe(0.5); // 40 of 80
    expect(breathingShare(0, 5)).toBe(0);
    expect(breathingShare(30, 0)).toBe(0);
  });
});
