/** The What If income picker closed on 12 lines (D-TL8, doc/tile-senza-buchi/README.md § 5). Invented figures. */
import { describe, expect, it } from 'vitest';
import { closeIncomeList, collectLeafKeys, countIncomeLines, NO_SUBCATEGORY_ID } from '@/components/fire-simulations/whatif/incomeSelection';
import type { IncomeSourceCategory } from '@/lib/services/fireService';

/** `subs` 0 = no subcategory, one line; k = its own line plus k. */
const source = (id: string, subs: number): IncomeSourceCategory => ({
  categoryId: id,
  categoryName: id,
  annualAmount: 1000,
  subCategories: subs === 0
    ? [{ subCategoryId: NO_SUBCATEGORY_ID, subCategoryName: '', annualAmount: 1000 }]
    : Array.from({ length: subs }, (_, i) => ({ subCategoryId: `s${i + 1}`, subCategoryName: `s${i + 1}`, annualAmount: 1000 / subs })),
});
const NONE = new Set<string>();

describe('closeIncomeList', () => {
  it('leaves a list of 12 lines whole', () => {
    // 1+5 + 1+4 + 1 = 12
    const sources = [source('a', 5), source('b', 4), source('c', 0)];
    expect(countIncomeLines(sources)).toBe(12);
    expect(closeIncomeList(sources, NONE)).toEqual({ sources, hiddenKeys: [] });
  });

  it('takes the first lines, and counts the entries left out', () => {
    // a: 6 lines, b: its own + 5 = 12; b has 8, so 3 are left, and c's one.
    const closed = closeIncomeList([source('a', 5), source('b', 8), source('c', 0)], NONE);
    expect(countIncomeLines(closed.sources)).toBeLessThanOrEqual(12);
    expect(closed.sources.map((c) => c.subCategories.length)).toEqual([5, 5]);
    expect(closed.hiddenKeys).toEqual(['b::s6', 'b::s7', 'b::s8', `c::${NO_SUBCATEGORY_ID}`]);
  });

  it('keeps every ticked entry on screen wherever it is, in the order of the list', () => {
    const closed = closeIncomeList([source('a', 14), source('b', 2), source('c', 0)], new Set(['b::s2', `c::${NO_SUBCATEGORY_ID}`]));
    // b's line and s2 (2) + c (1) leave 9: a's own line and 8 of its entries.
    expect(closed.sources.map((c) => [c.categoryId, c.subCategories.length])).toEqual([['a', 8], ['b', 1], ['c', 1]]);
    expect(closed.hiddenKeys).toContain('b::s1');
    expect(closed.hiddenKeys).not.toContain('b::s2');
  });

  it('stays at 12 lines when the ticked entries alone are more', () => {
    const sources = [source('a', 14), source('b', 6)];
    const closed = closeIncomeList(sources, new Set(collectLeafKeys(sources)));
    expect(countIncomeLines(closed.sources)).toBe(12);
    // 20 entries, 11 drawn under a's own line.
    expect(closed.hiddenKeys).toHaveLength(9);
  });

  it('fills the twelfth line with a one-line entry when the next category needs two', () => {
    // a: 11 lines; b needs its own and one more; c fits in the one left.
    const sources = [source('a', 10), source('b', 1), source('c', 0)];
    for (const pinned of [new Set(collectLeafKeys(sources)), NONE]) {
      const closed = closeIncomeList(sources, pinned);
      expect(countIncomeLines(closed.sources)).toBe(12);
      expect(closed.sources.map((c) => c.categoryId)).toEqual(['a', 'c']);
      expect(closed.hiddenKeys).toEqual(['b::s1']);
    }
  });
});
