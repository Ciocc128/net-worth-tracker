/**
 * The two reads a judgement stands on (doc/impegni-da-pagare/README.md § 9.4, Codex on PR #410): whichever answers first,
 * the page never shows one newer than the other. The case: a 300 € row set aside in December is brought back to it.
 */
import { describe, expect, it } from 'vitest';
import { isSamePair, nextJudgedPair, type JudgedPair, type ReadState } from '@/lib/utils/judgedPair';

const read = (data: string[] | undefined, extra: Partial<ReadState<string>> = {}): ReadState<string> => ({ data, busy: false, failed: false, ...extra });
const busy = { busy: true };

const BEFORE: JudgedPair<string> = { key: 'k', rows: ['spesa'], setAside: ['weekend'] };
const OLD_ROWS = BEFORE.rows as string[];
const OLD_ASIDE = BEFORE.setAside as string[];
const NEW_ROWS = ['spesa', 'weekend'];
const NEW_ASIDE: string[] = [];

describe('nextJudgedPair', () => {
  it.each([
    ['both in flight', read(OLD_ROWS, busy), read(OLD_ASIDE, busy)],
    ['the set-aside first', read(OLD_ROWS, busy), read(NEW_ASIDE)],
    ['the window first', read(NEW_ROWS), read(OLD_ASIDE, busy)],
  ])('should keep the last pair while a reread is under way: %s', (_, window, aside) => {
    expect(nextJudgedPair(BEFORE, 'k', window, aside)).toBe(BEFORE);
  });

  it('should move to the new pair once both have answered', () => {
    expect(nextJudgedPair(BEFORE, 'k', read(NEW_ROWS), read(NEW_ASIDE))).toEqual({ key: 'k', rows: NEW_ROWS, setAside: NEW_ASIDE });
  });

  it('should judge nothing when either reread fails with its old rows still there', () => {
    expect(nextJudgedPair(BEFORE, 'k', read(NEW_ROWS), read(OLD_ASIDE, { failed: true }))).toEqual({ key: 'k', rows: NEW_ROWS, setAside: null });
    expect(nextJudgedPair(BEFORE, 'k', read(OLD_ROWS, { failed: true }), read(NEW_ASIDE)).setAside).toBeNull();
  });

  it('should show the totals of a first read without waiting for the set-aside', () => {
    expect(nextJudgedPair(null, 'k', read(undefined, busy), read(undefined, busy)).rows).toBeUndefined();
    expect(nextJudgedPair(null, 'k', read(OLD_ROWS), read(undefined, busy))).toEqual({ key: 'k', rows: OLD_ROWS, setAside: null });
  });

  it('should never hold the pair of another window', () => {
    expect(nextJudgedPair(BEFORE, 'next', read(undefined, busy), read(undefined, busy))).toEqual({ key: 'next', rows: undefined, setAside: null });
  });

  // Codex, check of the fixes: a reread cut short can leave old rows beside a new set-aside, both in the cache.
  it('should judge nothing on a page opened on its cache until both reads have finished', () => {
    expect(nextJudgedPair(null, 'k', read(OLD_ROWS, busy), read(NEW_ASIDE, busy))).toEqual({ key: 'k', rows: OLD_ROWS, setAside: null });
    expect(nextJudgedPair(null, 'k', read(NEW_ROWS), read(OLD_ASIDE, busy)).setAside).toBeNull();
    const held = nextJudgedPair(null, 'k', read(OLD_ROWS, busy), read(NEW_ASIDE, busy));
    expect(nextJudgedPair(held, 'k', read(NEW_ROWS), read(NEW_ASIDE)).setAside).toBe(NEW_ASIDE);
  });
});

describe('isSamePair', () => {
  it('should compare the lists by identity, so a settled page stops updating', () => {
    expect(isSamePair(BEFORE, { ...BEFORE })).toBe(true);
    expect(isSamePair(BEFORE, { ...BEFORE, setAside: null })).toBe(false);
    expect(isSamePair(null, BEFORE)).toBe(false);
  });
});
