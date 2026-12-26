/**
 * bondPricing.ts — the ONE rule turning a Borsa Italiana quote into euro per unit (issue #340).
 *
 * The characterisation that used to live in assetDialogHelpers.test.ts pinned the OLD behaviour
 * («rawPrice unchanged when nominalValue is undefined») as correct: with the nominal empty a 93 %
 * quote was stored as 93 € per unit, and no quantity could make that right. These tests import the
 * real module, so a divergence between the dialog, the ledger form and the price cron is no longer
 * possible — they all call the same function.
 */

import { describe, it, expect } from 'vitest';
import {
  DEFAULT_BOND_NOMINAL_VALUE,
  effectiveBondNominal,
  effectiveIndexationCoefficient,
  isBondQuotedInPercent,
  openBondPrice,
  priceConvention,
  resolveBondPrice,
  resolveEditedBondPrice,
  toBorsaItalianaQuote,
} from '@/lib/utils/bondPricing';

describe('isBondQuotedInPercent', () => {
  it('is true for a bond in the bonds class with an ISIN', () => {
    expect(isBondQuotedInPercent({ type: 'bond', assetClass: 'bonds', isin: 'IT0005696338' })).toBe(true);
  });

  it('is false without an ISIN (a bond priced by hand, in euro)', () => {
    expect(isBondQuotedInPercent({ type: 'bond', assetClass: 'bonds' })).toBe(false);
    expect(isBondQuotedInPercent({ type: 'bond', assetClass: 'bonds', isin: '   ' })).toBe(false);
  });

  it('is false for a bond ETF, which is quoted in euro per share', () => {
    expect(isBondQuotedInPercent({ type: 'etf', assetClass: 'bonds', isin: 'IE00B0M62X26' })).toBe(false);
  });
});

describe('effectiveBondNominal / effectiveIndexationCoefficient', () => {
  it('defaults the nominal to 1 € per unit', () => {
    expect(DEFAULT_BOND_NOMINAL_VALUE).toBe(1);
    expect(effectiveBondNominal(undefined)).toBe(1);
    expect(effectiveBondNominal(NaN)).toBe(1);
    expect(effectiveBondNominal(0)).toBe(1);
    expect(effectiveBondNominal(1000)).toBe(1000);
  });

  it('defaults the coefficient to 1', () => {
    expect(effectiveIndexationCoefficient(undefined)).toBe(1);
    expect(effectiveIndexationCoefficient(NaN)).toBe(1);
    expect(effectiveIndexationCoefficient(0)).toBe(1);
    expect(effectiveIndexationCoefficient(1.25)).toBe(1.25);
  });
});

describe('resolveBondPrice', () => {
  it('applies the % of par conversion with an explicit nominal (the owner’s BTP Valore: 1000 € lots)', () => {
    // 104.2% of par with nominalValue=1000 → 1042€
    expect(resolveBondPrice(104.2, { nominalValue: 1000 }, true)).toBeCloseTo(1042);
    expect(resolveBondPrice(100, { nominalValue: 1000 }, true)).toBe(1000);
    expect(resolveBondPrice(95, { nominalValue: 1000 }, true)).toBe(950);
  });

  it('converts the quote even with the nominal EMPTY — one unit is 1 € of nominal (issue #340)', () => {
    // The reporter’s case: quantity 1000 (= 1.000 € nominal), Borsa Italiana at 93 → 0,93 € per unit,
    // so the position is worth 930 €, not 93.000 €.
    expect(resolveBondPrice(93, {}, true)).toBeCloseTo(0.93);
    expect(resolveBondPrice(93, { nominalValue: undefined }, true) * 1000).toBeCloseTo(930);
  });

  it('treats an explicit nominal of 1 exactly like an empty one', () => {
    expect(resolveBondPrice(104.2, { nominalValue: 1 }, true)).toBeCloseTo(1.042);
  });

  it('handles nominalValue=100 (BTP Valore mini lots)', () => {
    expect(resolveBondPrice(102.5, { nominalValue: 100 }, true)).toBeCloseTo(102.5);
  });

  it('multiplies a BTP€i quote by its indexation coefficient (the quote is real, the euro is not)', () => {
    // 97.38 real, nominal 1 €, coefficient 1.25 → 1,21725 € per unit
    expect(resolveBondPrice(97.38, { indexationCoefficient: 1.25 }, true)).toBeCloseTo(1.21725, 8);
    expect(resolveBondPrice(97.38, { nominalValue: 1000, indexationCoefficient: 1.25 }, true)).toBeCloseTo(1217.25, 8);
  });

  it('returns the raw price unchanged when the asset is not a bond quoted in percent', () => {
    expect(resolveBondPrice(150, { nominalValue: 1000 }, false)).toBe(150);
    expect(resolveBondPrice(150, { indexationCoefficient: 1.25 }, false)).toBe(150);
  });
});

describe('toBorsaItalianaQuote', () => {
  it('is the inverse of resolveBondPrice on the same basis', () => {
    for (const basis of [{}, { nominalValue: 1000 }, { nominalValue: 100 }, { nominalValue: 1, indexationCoefficient: 1.23456 }]) {
      const eur = resolveBondPrice(97.4843, basis, true);
      expect(toBorsaItalianaQuote(eur, basis)).toBeCloseTo(97.4843, 8);
    }
  });

  it('shows the owner’s stored 967,4843 € per lot as 96,74843 on the exchange', () => {
    expect(toBorsaItalianaQuote(967.4843, { nominalValue: 1000 })).toBeCloseTo(96.74843, 8);
  });
});

describe('resolveEditedBondPrice', () => {
  // 97 stored prices with a long binary tail: one in three moves through the quote and back.
  const stored = Array.from({ length: 97 }, (_, i) => 0.9 + i / 997);
  const basis = { nominalValue: 1, indexationCoefficient: 1.23456 };

  it('gives back an untouched price as it was read, which the plain conversion does not', () => {
    const back = stored.map((eur) => {
      const opened = openBondPrice(eur, basis);
      return { edited: resolveEditedBondPrice(opened.quote, basis, true, opened), plain: resolveBondPrice(opened.quote, basis, true) };
    });
    expect(back.map(({ edited }) => edited)).toEqual(stored);
    expect(back.map(({ plain }) => plain)).not.toEqual(stored);
  });

  it('converts again when the quote, the nominal or the coefficient changes', () => {
    const opened = openBondPrice(1.2, { nominalValue: 1, indexationCoefficient: 1.2 });
    expect(opened.quote).toBeCloseTo(100, 10);
    expect(resolveEditedBondPrice(50, opened.basis, true, opened)).toBeCloseTo(0.6, 10);
    expect(resolveEditedBondPrice(opened.quote, { nominalValue: 1000, indexationCoefficient: 1.2 }, true, opened)).toBeCloseTo(1200, 8);
    expect(resolveEditedBondPrice(opened.quote, { nominalValue: 1, indexationCoefficient: 1.5 }, true, opened)).toBeCloseTo(1.5, 10);
  });

  it('leaves alone a price that is not a quote', () => {
    expect(resolveEditedBondPrice(85.1234, {}, false, null)).toBe(85.1234);
  });
});

describe('priceConvention', () => {
  const bond = { type: 'bond', assetClass: 'bonds', isin: 'IT0005696338', currency: 'EUR' };

  it('changes with the nominal, the ISIN, the indexation and the currency of a bond', () => {
    const opened = priceConvention(bond, 1000);
    expect(priceConvention({ ...bond }, 1000)).toBe(opened);
    expect(priceConvention(bond, 100)).not.toBe(opened);
    expect(priceConvention({ ...bond, isin: undefined }, 1000)).not.toBe(opened);
    expect(priceConvention(bond, 1000, true)).not.toBe(opened);
    // Another bond on the same document, priced the same way: 97,5 was the quote of the first one.
    expect(priceConvention({ ...bond, isin: 'IT0000000002' }, 1000)).not.toBe(opened);
    expect(priceConvention({ ...bond, isin: ' it0005696338 ' }, 1000)).toBe(opened);
    expect(priceConvention({ ...bond, currency: 'USD' }, 1000)).not.toBe(opened);
  });

  it('is the same where the figures mean the same', () => {
    expect(priceConvention(bond, undefined)).toBe(priceConvention(bond, 1));
    const etf = { type: 'etf', assetClass: 'equity' };
    expect(priceConvention(etf, undefined)).toBe(priceConvention({ ...etf, currency: 'EUR' }, 1000));
  });
});
