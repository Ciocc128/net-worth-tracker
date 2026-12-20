import { describe, expect, it } from 'vitest';
import { describeTaxTreatmentChoice, proposeTaxTreatment, resolveTaxTreatment } from '@/lib/utils/taxTreatment';
import type { Asset } from '@/types/assets';

type A = Pick<Asset, 'type' | 'taxRate' | 'taxTreatment'>;
const asset = (over: Partial<A> & Pick<A, 'type'>): A => ({ taxRate: 26, ...over });

describe('proposeTaxTreatment (D-RC2, § 5.2)', () => {
  it.each([
    ['etf', 26, 'fund'],
    ['stock', 26, 'other'],
    ['commodity', 26, 'other'],
    ['bond', 12.5, 'govBond'],
    ['bond', 26, 'other'],
    ['bond', undefined, 'other'],
    ['crypto', 26, 'unsupported'],
  ] as const)('%s at rate %s proposes %s', (type, taxRate, expected) => {
    expect(proposeTaxTreatment({ type, taxRate })).toBe(expected);
  });

  it.each(['cash', 'realestate', 'pensionFund', 'loan'] as const)('%s has no sale tax to estimate', (type) => {
    expect(proposeTaxTreatment({ type, taxRate: 26 })).toBeNull();
  });
});

describe('resolveTaxTreatment', () => {
  it('is unconfirmed while nothing is saved: the proposal', () => {
    expect(resolveTaxTreatment(asset({ type: 'etf' }))).toEqual({ treatment: 'fund', confirmed: false });
  });

  it('a gold ETC saved as «etf» and confirmed «other» is the saved choice, not the proposal', () => {
    expect(resolveTaxTreatment(asset({ type: 'etf', taxTreatment: 'other' }))).toEqual({ treatment: 'other', confirmed: true });
  });

  it('a type outside the ledger has none, even with a stored value', () => {
    expect(resolveTaxTreatment(asset({ type: 'cash', taxTreatment: 'fund' }))).toBeNull();
  });
});

describe('describeTaxTreatmentChoice', () => {
  it('says «Proposto dal tipo» while nothing is saved', () => {
    expect(describeTaxTreatmentChoice({ type: 'etf', taxRate: 26 }, undefined)).toMatch(/^Proposto dal tipo «ETF»/);
  });

  it('says what the type proposed when the owner chose another', () => {
    const line = describeTaxTreatmentChoice({ type: 'etf', taxRate: 26 }, 'other');
    expect(line).toMatch(/^Scelta da te · il tipo «ETF» proponeva «ETF o fondo»/);
    expect(line).toMatch(/usa lo zainetto/);
  });

  it('does not repeat the proposal when the choice equals it', () => {
    expect(describeTaxTreatmentChoice({ type: 'etf', taxRate: 26 }, 'fund')).toMatch(/^Scelta da te\. /);
  });

  it('is null for a type with no sale tax', () => {
    expect(describeTaxTreatmentChoice({ type: 'cash', taxRate: undefined }, undefined)).toBeNull();
  });
});
