/** The figures of a payment typed per unit (doc/specs/virgola-importi.md § 6.2.7). Every figure is invented. */
import { describe, expect, it } from 'vitest';
import { dividendTotals, openDividend, proposeWithholding, readDividendFigures, type OpenedDividend } from '@/lib/utils/dividendFigures';
import { EMPTY_DRAFT, PRECISE, priceRule, seedDraft, typeDraft } from '@/lib/utils/numberInput';

const opened: OpenedDividend = { grossPerUnit: 0.02, taxPerUnit: 10 / 3000, units: 3000, grossAmount: 60, taxAmount: 10, netAmount: 50 };
const { grossPerUnit, taxPerUnit, units } = opened;

describe('dividendTotals', () => {
  it('keeps the stored totals while nobody touches a figure', () => {
    expect(dividendTotals({ grossPerUnit, taxPerUnit, units }, opened)).toEqual({ grossAmount: 60, taxAmount: 10, netAmount: 50 });
  });

  it('keeps the tax when only the gross changes, and splits it when the units do', () => {
    const newGross = dividendTotals({ grossPerUnit: 0.03, taxPerUnit, units }, opened);
    expect(newGross.taxAmount).toBe(10);
    expect(newGross.grossAmount).toBeCloseTo(90, 10);
    expect(newGross.netAmount).toBeCloseTo(80, 10);
    expect(dividendTotals({ grossPerUnit, taxPerUnit, units: 1500 }, opened).taxAmount).toBeCloseTo(5, 10);
  });

  it('computes a new payment from its figures', () => {
    expect(dividendTotals({ grossPerUnit: 0.5, taxPerUnit: 0.13, units: 100 })).toEqual({ grossAmount: 50, taxAmount: 13, netAmount: 37 });
  });
});

describe('readDividendFigures', () => {
  const price = priceRule('EUR');
  const drafts = {
    grossAmountPerShare: typeDraft(EMPTY_DRAFT, '0,8125', price),
    withholdingTax: typeDraft(EMPTY_DRAFT, '0', price),
    sharesHeld: seedDraft(100, PRECISE),
  };

  it('reads the comma, and a withholding of 0 is one', () => {
    expect(readDividendFigures(drafts, 'EUR')).toEqual({ figures: { grossAmountPerShare: 0.8125, withholdingTax: 0, sharesHeld: 100 }, problems: [] });
  });

  it('asks for every figure in its own words', () => {
    const empty = { grossAmountPerShare: EMPTY_DRAFT, withholdingTax: EMPTY_DRAFT, sharesHeld: EMPTY_DRAFT };
    expect(readDividendFigures(empty, 'EUR').problems.map(({ message }) => message)).toEqual([
      'Inserisci l’importo lordo per unità',
      'Inserisci la ritenuta per unità, anche 0',
      'Inserisci le unità possedute',
    ]);
  });

  it('shows a stored withholding at eight decimals and saves the one it was', () => {
    const seeded = seedDraft(10 / 3000, price);
    expect(seeded.text).toBe('0,00333333');
    expect(readDividendFigures({ ...drafts, withholdingTax: seeded }, 'EUR').figures.withholdingTax).toBe(10 / 3000);
  });
});

it('proposeWithholding keeps the decimals its field can show', () => {
  expect(proposeWithholding(0.8125, 12.5)).toBe(0.1015625);
  expect(proposeWithholding(1, 26)).toBe(0.26);
});

it('openDividend gives back the gross it read, to the last digit', () => {
  const totals = { grossAmount: 123451.2345678, taxAmount: 0, netAmount: 123451.2345678 };
  for (const [stored, text] of [[12345.12345678, '12345,12345678'], [6.500000000000001, '6,5']] as const) {
    const seeded = seedDraft(openDividend({ dividendPerShare: stored, quantity: 10, ...totals }).grossPerUnit, priceRule('EUR'));
    expect(seeded.text).toBe(text);
    const drafts = { grossAmountPerShare: seeded, withholdingTax: seedDraft(0, priceRule('EUR')), sharesHeld: seedDraft(10, PRECISE) };
    expect(readDividendFigures(drafts, 'EUR').figures.grossAmountPerShare).toBe(stored);
  }
});
