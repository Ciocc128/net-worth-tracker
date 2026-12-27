/**
 * The typed figures of Allocazione, Accumulo and the goals (VI3a, doc/specs/virgola-importi.md § 4.3, § 4.7, § 8):
 * the manual record (D-VI8), the sale of whole shares, the fields of a plan that stop its save, the % | quote switch,
 * and the class targets typed with four decimals. Invented round figures.
 */
import { describe, expect, it } from 'vitest';
import { partialSaleProblem, planFigureProblem, readManualRecord, switchQuota, type Quota } from '@/lib/utils/allocationFigures';
import { EMPTY_DRAFT, EURO, PERCENT, PRECISE, isWholeSum, readableValue, seedDraft, shownDraft, typeDraft } from '@/lib/utils/numberInput';
import { sumsToHundred } from '@/lib/utils/allocationTargetValidation';
import {
  CLASS_TARGET,
  MIN_SALE,
  SHARE_TARGET,
  composeTargetsWrite,
  createTargetsDraft,
  isTargetsDirty,
  revealTargetProblem,
  targetFieldId,
  targetsDraftReducer,
  type TargetsDraft,
} from '@/lib/utils/targetsDraft';

const typed = (text: string, rule = EURO) => typeDraft(EMPTY_DRAFT, text, rule);

describe('a line recorded by hand (D-VI8)', () => {
  it('needs both figures, above zero', () => {
    expect(readManualRecord({ quantity: EMPTY_DRAFT, amount: typed('0') })).toEqual({
      ok: false,
      quantityProblem: 'Inserisci le quote',
      amountProblem: 'Il controvalore deve essere maggiore di zero',
    });
  });

  it('reads a comma, and a sale has an amount alone', () => {
    expect(readManualRecord({ quantity: typed('12,5', PRECISE), amount: typed('1.005,00') })).toEqual({ ok: true, quantity: 12.5, amount: 1005 });
    expect(readManualRecord({ amount: typed('250,50') })).toEqual({ ok: true, quantity: undefined, amount: 250.5 });
  });

  it('refuses what cannot be read', () => {
    expect(readManualRecord({ amount: typed('1,5,0') }).ok).toBe(false);
  });
});

describe('the shares to sell', () => {
  it('are whole and fewer than all of them', () => {
    expect(partialSaleProblem(typed('9', { kind: 'integer' }), 10)).toBeNull();
    expect(partialSaleProblem(typed('2,5', { kind: 'integer' }), 10)).toBe('Scrivi un numero intero');
    expect(partialSaleProblem(typed('10', { kind: 'integer' }), 10)).toBe('Al massimo 9 quote: per venderle tutte scegli «Vendi»');
  });
});

describe('the figures of a plan', () => {
  const assets = new Map([['a', { name: 'Upupa', quantity: 10 }]]);
  const draft = {
    liquidity: { reserveEur: 0, monthlyInflowEur: 500 },
    positions: [{ id: 'p', label: 'Upupa', targetPercentage: 100, memberAssetIds: ['a'] }],
    disposals: [],
  };

  it('stops on an unreadable field and names it', () => {
    const inflow = { draft: typed('5,0,0'), applied: 500 };
    expect(planFigureProblem(draft, { inflow }, assets, new Set())).toBe('Afflusso mensile: non riesco a leggere la cifra. Scrivila come 1234,50');
  });

  it('forgets a text the app has written over, and a sale already executed', () => {
    expect(planFigureProblem(draft, { inflow: { draft: typed('5,0,0'), applied: 300 } }, assets, new Set())).toBeNull();
    const sale = { draft: typed('x', { kind: 'integer' }), applied: undefined };
    expect(planFigureProblem(draft, { 'sale:a': sale }, assets, new Set())).toContain('Upupa');
    expect(planFigureProblem(draft, { 'sale:a': sale }, assets, new Set(['a']))).toBeNull();
  });
});

describe('% ↔ quote', () => {
  const rules = { percent: PERCENT, units: PRECISE };
  const toUnits = (percent: number) => (percent / 100) * 3;
  const toPercent = (units: number) => (units / 3) * 100;

  it('gives back the figure of before when nothing was written in between', () => {
    const current: Quota = { mode: 'units', draft: seedDraft(1, PRECISE) };
    const there = switchQuota(current, null, 'percent', rules, toPercent);
    expect(readableValue(there.quota.draft)).toBe(33.3333);
    const back = switchQuota(there.quota, there.before, 'units', rules, toUnits);
    expect(back.quota).toBe(current);
  });

  it('converts what was written', () => {
    const current: Quota = { mode: 'percent', draft: typed('50', PERCENT) };
    expect(readableValue(switchQuota(current, null, 'units', rules, toUnits).quota.draft)).toBe(1.5);
  });
});

describe('a field over a number the screen holds', () => {
  it('keeps the text while the number is the one it gave', () => {
    const entry = { draft: typed('33,', PERCENT), applied: 33 };
    expect(shownDraft(entry, 33, PERCENT).text).toBe('33,');
    expect(shownDraft(entry, 40, PERCENT).text).toBe('40');
  });

  it('counts 33,33 three times as 100, within 0,01', () => {
    expect(isWholeSum(33.33 * 3)).toBe(true);
    expect(sumsToHundred(33.3333 * 3)).toBe(true);
    expect(isWholeSum(99.98)).toBe(false);
  });
});

describe('the class targets, typed', () => {
  const loaded = (): TargetsDraft =>
    targetsDraftReducer(createTargetsDraft(), {
      type: 'reset',
      document: null,
      fallbackTargets: {
        equity: {
          targetPercentage: 100,
          subCategoryConfig: { enabled: true, categories: ['Alfa', 'Beta', 'Gamma'] },
          subTargets: { Alfa: 40, Beta: 30, Gamma: 30 },
        },
      },
    });

  const typeSub = (state: TargetsDraft, index: number, text: string): TargetsDraft => {
    const draft = typeDraft(seedDraft(state.slice.classes.equity.subTargets[index].percentage, SHARE_TARGET), text, SHARE_TARGET);
    const subTargets = state.slice.classes.equity.subTargets.map((target, i) =>
      i === index ? { ...target, percentage: readableValue(draft) ?? target.percentage, typed: { draft, applied: readableValue(draft) ?? target.percentage } } : target
    );
    return targetsDraftReducer(state, { type: 'setClass', assetClass: 'equity', patch: { subTargets } });
  };

  it('writes three targets of 33,3333 as typed', () => {
    let state = loaded();
    for (const index of [0, 1, 2]) state = typeSub(state, index, '33,3333');
    const result = composeTargetsWrite(state.slice, state.saved);
    expect(result.ok && result.write.targets.equity.subTargets).toEqual({ Alfa: 33.3333, Beta: 33.3333, Gamma: 33.3333 });
  });

  it('counts a change of the fourth decimal as an edit', () => {
    const state = typeSub(loaded(), 0, '40,0001');
    expect(isTargetsDirty(state.slice, state.saved)).toBe(true);
  });

  it('refuses an unreadable row, shows the bar for it and takes the reader there', () => {
    const state = typeSub(loaded(), 0, '4,0,0');
    expect(isTargetsDirty(state.slice, state.saved)).toBe(true);
    const result = composeTargetsWrite(state.slice, state.saved);
    expect(result).toMatchObject({ ok: false, problem: { kind: 'field', label: '«Alfa» (Azioni)' } });
    if (result.ok) return;
    const reveal = revealTargetProblem(result.problem, state.slice);
    expect(reveal.fieldId).toBe(targetFieldId.subPct('equity', 0));
    expect(reveal.slice.classes.equity.expanded).toBe(true);
  });

  it('refuses a share above 100 instead of correcting it', () => {
    const state = typeSub(loaded(), 0, '140');
    expect(composeTargetsWrite(state.slice, state.saved)).toMatchObject({ ok: false, problem: { message: 'Una percentuale non può superare il 100%' } });
  });

  it('does not ask for the minimum order of a rule that has none', () => {
    const state = loaded();
    const minSaleTyped = { draft: typeDraft(EMPTY_DRAFT, 'x', MIN_SALE), applied: Number.NaN };
    const slice = { ...state.slice, minSaleTyped, rebalanceRule: { band: { type: 'rule525' as const }, method: 'trade' as const } };
    expect(composeTargetsWrite(slice, state.saved).ok).toBe(true);
    const excess = { ...slice, rebalanceRule: { ...slice.rebalanceRule, method: 'excessOnly' as const, minSaleEur: Number.NaN } };
    expect(composeTargetsWrite(excess, state.saved)).toMatchObject({ ok: false, problem: { label: 'Ordine minimo' } });
  });

  it('lets a class pass 100% under leverage', () => {
    expect(readableValue(typeDraft(EMPTY_DRAFT, '150', CLASS_TARGET))).toBe(150);
  });
});
