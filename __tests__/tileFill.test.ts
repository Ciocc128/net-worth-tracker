import { describe, expect, it } from 'vitest';
import { arrangementExcess, pickArrangement, rowsThatFit, type MeasuredTile } from '@/lib/utils/tileFill';

const tile = (height: number, capacity = 0, absorbs = true): MeasuredTile => ({ height, capacity, absorbs });

describe('arrangementExcess', () => {
  it('is zero when the shorter column can breathe up to the taller one', () => {
    // 400 + 10 + 500 = 910 against 1000: 90 to absorb, two tiles take 48 each.
    expect(arrangementExcess([[tile(400), tile(500)], [tile(1000)]], 10)).toBe(0);
  });

  it('is what is left once every tile of the shorter column is full', () => {
    // 1000 − 910 = 90; only one of the two tiles absorbs: 90 − 48.
    expect(arrangementExcess([[tile(400), tile(500, 0, false)], [tile(1000)]], 10)).toBe(42);
  });

  it('counts the real content a tile can add before the air', () => {
    expect(arrangementExcess([[tile(500, 200)], [tile(700)]], 10)).toBe(0);
    expect(arrangementExcess([[tile(500, 100)], [tile(700)]], 10)).toBe(52);
  });
});

describe('pickArrangement', () => {
  const short = [[tile(500)], [tile(1000)]];
  const even = [[tile(700)], [tile(720)]];

  it('keeps the first arrangement on a tie, even when both fit', () => {
    expect(pickArrangement([even, even], 10)).toBe(0);
    expect(pickArrangement([[[tile(700)], [tile(740)]], even], 10)).toBe(0);
  });

  it('takes the second when only the second absorbs everything', () => {
    expect(pickArrangement([short, even], 10)).toBe(1);
  });

  it('takes the least bad when none does', () => {
    expect(pickArrangement([[[tile(100)], [tile(1000)]], short], 10)).toBe(1);
  });
});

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
