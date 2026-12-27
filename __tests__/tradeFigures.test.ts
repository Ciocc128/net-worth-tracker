/** The typed figures of a trade (doc/specs/virgola-importi.md § 6.2.1, 6.2.3, 6.2.6, 6.3.1). Every figure is invented. */
import { describe, expect, it } from 'vitest';
import { EMPTY_DRAFT, EURO, PRECISE, priceRule, seedDraft, typeDraft, type NumberRule } from '@/lib/utils/numberInput';
import { readTradeFigures, resolveClearedToSend, resolveFeesToSend, type TradeFigureContext } from '@/lib/utils/tradeFigures';

const PRICE = priceRule('EUR');
const written = (text: string, rule: NumberRule = EURO) => typeDraft(EMPTY_DRAFT, text, rule);
const context = (over: Partial<TradeFigureContext> = {}): TradeFigureContext => ({ price: PRICE, isBaseline: false, isEuroIndexed: false, ...over });
const trade = (over: object = {}) => ({
  type: 'buy' as const,
  quantity: written('10', PRECISE),
  pricePerUnit: written('50', PRICE),
  fees: EMPTY_DRAFT,
  withheldTaxEur: EMPTY_DRAFT,
  indexationCoefficient: EMPTY_DRAFT,
  ...over,
});
const fieldsOf = (result: ReturnType<typeof readTradeFigures>) => result.problems.map(({ field }) => field);

describe('readTradeFigures', () => {
  it('reads a buy written with commas (6.2.1) and one with the dot and «€» (6.3.1)', () => {
    const commas = readTradeFigures(trade({ quantity: written('12,5', PRECISE), pricePerUnit: written('80,40', PRICE), fees: written('1,50') }), context());
    expect(commas.problems).toEqual([]);
    expect(commas.figures).toMatchObject({ quantity: 12.5, pricePerUnit: 80.4, fees: 1.5 });
    const dots = readTradeFigures(trade({ quantity: written('2,5', PRECISE), pricePerUnit: written('40.20', PRICE), fees: written('1,50 €') }), context());
    expect(dots.figures).toMatchObject({ quantity: 2.5, pricePerUnit: 40.2, fees: 1.5 });
  });

  it('stops on a fee that cannot be read (6.2.3) and accepts it once corrected', () => {
    const refused = readTradeFigures(trade({ fees: written('1,5,0') }), context());
    expect(fieldsOf(refused)).toEqual(['fees']);
    expect(refused.figures.fees).toBeUndefined();
    expect(readTradeFigures(trade({ fees: written('1,50') }), context()).figures.fees).toBe(1.5);
  });

  it('asks for quantity and price, above zero', () => {
    expect(fieldsOf(readTradeFigures(trade({ quantity: EMPTY_DRAFT, pricePerUnit: EMPTY_DRAFT }), context()))).toEqual(['quantity', 'pricePerUnit']);
    expect(fieldsOf(readTradeFigures(trade({ quantity: written('0', PRECISE) }), context()))).toEqual(['quantity']);
  });

  it('is not stopped by a field the form does not show', () => {
    const unreadable = written('1,5,0');
    expect(readTradeFigures(trade({ withheldTaxEur: unreadable, indexationCoefficient: unreadable }), context()).problems).toEqual([]);
    expect(readTradeFigures(trade({ type: 'adjustment', fees: unreadable }), context()).problems).toEqual([]);
    expect(readTradeFigures(trade({ fees: unreadable }), context({ isBaseline: true })).problems).toEqual([]);
    expect(fieldsOf(readTradeFigures(trade({ type: 'sell', withheldTaxEur: unreadable }), context()))).toEqual(['withheldTaxEur']);
    expect(fieldsOf(readTradeFigures(trade({ indexationCoefficient: unreadable }), context({ isEuroIndexed: true })))).toEqual(['indexationCoefficient']);
  });

  it('keeps figures beyond what the fields show when nobody touches them (6.2.4)', () => {
    const { figures } = readTradeFigures(trade({ quantity: seedDraft(0.00000001, PRECISE), pricePerUnit: seedDraft(97.3872612345, PRICE) }), context());
    expect(figures).toMatchObject({ quantity: 0.00000001, pricePerUnit: 97.3872612345 });
  });
});

describe('resolveFeesToSend', () => {
  it('sends 0 to take away the fee a trade had: an absent key would keep it (6.2.6)', () => {
    expect(resolveFeesToSend(undefined, 2)).toBe(0);
    expect(resolveFeesToSend(0, 2)).toBe(0);
    expect(resolveFeesToSend(1.5, 2)).toBe(1.5);
  });

  it('says nothing where there was no fee', () => {
    expect(resolveFeesToSend(undefined, undefined)).toBeUndefined();
    expect(resolveFeesToSend(0, undefined)).toBeUndefined();
    expect(resolveFeesToSend(0, 0)).toBeUndefined();
  });
});

describe('resolveClearedToSend', () => {
  it('sends null to take away what the trade had: an absent key would keep it', () => {
    expect(resolveClearedToSend(undefined, 'cash-1')).toBeNull();
    expect(resolveClearedToSend('cash-2', 'cash-1')).toBe('cash-2');
  });

  it('says nothing where there was nothing', () => {
    expect(resolveClearedToSend(undefined, undefined)).toBeUndefined();
    expect(resolveClearedToSend('cash-1', undefined)).toBe('cash-1');
  });
});
