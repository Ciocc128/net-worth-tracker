import { describe, expect, it } from 'vitest';
import { expiringThisYear, isTaxLossExpired, liveTaxLosses, parseTaxLosses, taxLossExpiry, totalTaxLossEur } from '@/lib/utils/taxLosses';

const LOSSES = {
  asOf: '2027-03-28',
  rows: [
    { id: 'b', year: 2025, amountEur: 450 },
    { id: 'a', year: 2023, amountEur: 300 },
    { id: 'old', year: 2022, amountEur: 100 },
  ],
};

describe('taxLossExpiry', () => {
  it('is 31/12 of year + 4', () => {
    expect(taxLossExpiry(2023)).toBe('2027-12-31');
    expect(taxLossExpiry(2025)).toBe('2029-12-31');
  });
});

describe('criterion 11: an expired row does not count', () => {
  // 2022 + 4 = 2026 < 2027 → expired in a review dated 2027; 2023 + 4 = 2027 is still usable that year.
  it('2022 is expired on 2027-03-28, 2023 is not', () => {
    expect(isTaxLossExpired({ year: 2022 }, '2027-03-28')).toBe(true);
    expect(isTaxLossExpired({ year: 2023 }, '2027-03-28')).toBe(false);
  });

  it('liveTaxLosses drops the expired one and orders the oldest first', () => {
    expect(liveTaxLosses(LOSSES, '2027-03-28').map((row) => row.id)).toEqual(['a', 'b']);
  });

  it('a row is usable on 31/12 of its last year and gone on 1/1 after', () => {
    expect(isTaxLossExpired({ year: 2023 }, '2027-12-31')).toBe(false);
    expect(isTaxLossExpired({ year: 2023 }, '2028-01-01')).toBe(true);
  });

  it('nothing saved = no rows', () => {
    expect(liveTaxLosses(undefined, '2027-03-28')).toEqual([]);
  });
});

describe('totals and the expiring row', () => {
  it('300 + 450 = 750', () => {
    expect(totalTaxLossEur(liveTaxLosses(LOSSES, '2027-03-28'))).toBe(750);
  });

  it('the row that expires this year is the 2023 one', () => {
    expect(expiringThisYear(liveTaxLosses(LOSSES, '2027-03-28'), '2027-03-28').map((row) => row.id)).toEqual(['a']);
  });
});

describe('parseTaxLosses', () => {
  it('keeps valid rows and drops the invalid ones', () => {
    const parsed = parseTaxLosses({
      asOf: '2027-03-28',
      rows: [
        { id: 'ok', year: 2024, amountEur: 100 },
        { id: 'zero', year: 2024, amountEur: 0 },
        { id: 'neg', year: 2024, amountEur: -5 },
        { id: 'year', year: 1999, amountEur: 10 },
        { id: 'frac', year: 2024.5, amountEur: 10 },
        'junk',
      ],
    });
    expect(parsed?.rows.map((row) => row.id)).toEqual(['ok']);
  });

  it('a missing or malformed date, or no valid row, is nothing saved', () => {
    expect(parseTaxLosses({ asOf: 'x', rows: [{ id: 'a', year: 2024, amountEur: 1 }] })).toBeUndefined();
    expect(parseTaxLosses({ asOf: '2027-03-28', rows: [] })).toBeUndefined();
    expect(parseTaxLosses(null)).toBeUndefined();
  });

  it('gives an id to a row that has none', () => {
    expect(parseTaxLosses({ asOf: '2027-03-28', rows: [{ year: 2024, amountEur: 1 }] })?.rows[0].id).toBe('row-0');
  });
});
