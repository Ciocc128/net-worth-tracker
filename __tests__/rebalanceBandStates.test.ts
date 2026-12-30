/**
 * RB1 — the class band states, the excess to half band and the verdict born from them
 * (doc/ribilanciamento-2027/README.md § 5.3–5.6, § 8 R1–R5, criteria 1–13, 21, 23).
 *
 * The reference portfolio is the dossier's, invented: final target 70 · 20 · 20 · 10 · 10 (Azioni,
 * Obbligazioni, Trend, Materie prime, Carry), rule 5/25 → bands 5 · 5 · 5 · 2,5 · 2,5. Every class
 * percentage below is the dossier's look-through, worked out by hand there and repeated in the
 * comments here; the expected values are never copied from the code's output.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
import {
  classBandState,
  countOutOfBand,
  excessToHalfBand,
  type RebalanceBand,
  type RebalanceRule,
} from '@/lib/utils/allocationUtils';
import { buildClassBandRows, findBandReentries, summarizeBandRows, type ClassGap } from '@/lib/utils/allocazioneSummary';
import { buildAllocazioneVerdict, describeClassCure, type AllocazioneVerdictInput } from '@/lib/utils/allocazioneNarrative';
import type { ClassTrajectoryPoint } from '@/lib/utils/accumulationPlanUtils';

const RULE_525: RebalanceBand = { type: 'rule525' };
const TRADE: RebalanceRule = { band: RULE_525, method: 'trade' };
const EXCESS: RebalanceRule = { band: RULE_525, method: 'excessOnly', sellTo: 'halfBand', minSaleEur: 1000 };
const CONTRIBUTIONS: RebalanceRule = { band: RULE_525, method: 'contributionsOnly' };

const TARGETS = { equity: 70, bonds: 20, trend: 20, commodity: 10, carry: 10 } as const;
const LABELS = { equity: 'Azioni', bonds: 'Obbligazioni', trend: 'Trend', commodity: 'Materie prime', carry: 'Carry' } as const;
type Key = keyof typeof TARGETS;

/** The gaps of a portfolio given as class percentages on the market base `M`. */
function gapsOf(current: Record<Key, number>, marketValue: number): ClassGap[] {
  return (Object.keys(TARGETS) as Key[]).map((key) => ({
    assetClass: key,
    label: LABELS[key],
    currentPercentage: current[key],
    targetPercentage: TARGETS[key],
    differencePp: current[key] - TARGETS[key],
    differenceValue: ((current[key] - TARGETS[key]) / 100) * marketValue,
    currentValue: (current[key] / 100) * marketValue,
    action: 'OK',
    dormant: false,
  }));
}

const rowsOf = (current: Record<Key, number>, rule: RebalanceRule, marketValue = 100000, reentries = {}) =>
  buildClassBandRows({ gaps: gapsOf(current, marketValue), band: rule.band, rule, marketValue, reentries });
const stateOf = (rows: ReturnType<typeof rowsOf>, key: Key) => rows.find((row) => row.assetClass === key)!;
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

function verdict(rows: ReturnType<typeof rowsOf>, rule: RebalanceRule) {
  const input: AllocazioneVerdictInput = { hasAssets: true, excludedValue: 0, bandRows: rows, rule, leverage: null, nextMoney: null, orphans: [] };
  return buildAllocazioneVerdict(input);
}

// R1 — Azioni 68, Obbligazioni 24, Trend 18, Materie prime 8, Carry 8: drifts −2 · +4 · −2 · −2 · −2.
const R1 = { equity: 68, bonds: 24, trend: 18, commodity: 8, carry: 8 };
// R2 — Azioni 64 (−6, below), Obbligazioni 26 (+6, above), Trend 18, Materie prime 10, Carry 8.
const R2 = { equity: 64, bonds: 26, trend: 18, commodity: 10, carry: 8 };
// R3 — Azioni 65 (−5 = −b, the edge), Obbligazioni 24, Trend 18, Materie prime 13 (+3 > 2,5), Carry 6 (−4).
const R3 = { equity: 65, bonds: 24, trend: 18, commodity: 13, carry: 6 };
// R4 — on M = 60.000: Azioni 65,4, Obbligazioni 24, Trend 20, Materie prime 12,6 (+2,6), Carry 4 (−6).
const R4 = { equity: 65.4, bonds: 24, trend: 20, commodity: 12.6, carry: 4 };

describe('R1 — everything in band (criteria 1, 3)', () => {
  it('reads five classes in band and titles «Tutte le classi sono in banda.», positive, no score', () => {
    const rows = rowsOf(R1, TRADE);
    expect(rows.every((row) => row.state === 'in')).toBe(true);
    expect(summarizeBandRows(rows)).toEqual({ inBand: 5, total: 5, above: [], below: [] });
    const { headline, tone } = verdict(rows, TRADE);
    expect(headline).toBe('Tutte le classi sono in banda.');
    expect(tone).toBe('positive');
    expect(headline).not.toMatch(/Allineato/);
  });
});

describe('R2 — one above, one below (criteria 4–7, 21)', () => {
  it('counts 2 out of band, 3 su 5 in band (the PDF\'s figure)', () => {
    const byClass = Object.fromEntries(gapsOf(R2, 100000).map((gap) => [gap.assetClass, { difference: gap.differencePp, targetPercentage: gap.targetPercentage }]));
    expect(countOutOfBand(byClass, RULE_525)).toBe(2);
    expect(summarizeBandRows(rowsOf(R2, TRADE))).toMatchObject({ inBand: 3, total: 5 });
  });

  it('with «Taglia il sovrappeso» sells bonds to half band: (26 − 22,5) / 100 × 100.000 = 3.500 €', () => {
    const rows = rowsOf(R2, EXCESS);
    expect(stateOf(rows, 'bonds')).toMatchObject({ state: 'above', cure: 'sellToHalfBand' });
    expect(stateOf(rows, 'bonds').excessEur).toBeCloseTo(3500, 6);
    expect(stateOf(rows, 'equity')).toMatchObject({ state: 'below', cure: 'contributions' });
    const { headline, tone } = verdict(rows, EXCESS);
    expect(headline).toBe('Obbligazioni sopra la banda: vendita alla prossima revisione.');
    expect(tone).toBe('warning');
  });

  it('the excess is neither the edge (1.000 €) nor the target (6.000 €), criterion 5', () => {
    // excessToHalfBand on the bonds alone: drift +6, b = 5 → (6 − 2,5) / 100 × 100.000.
    expect(excessToHalfBand({ difference: 6, targetPercentage: 20 }, RULE_525, 100000)).toBeCloseTo(3500, 6);
    expect(excessToHalfBand({ difference: 6, targetPercentage: 20 }, RULE_525, 100000)).not.toBeCloseTo(1000, 0);
  });

  it('with «Riporta al target» sells to the target and buys the shortfall, criterion 6', () => {
    const rows = rowsOf(R2, TRADE);
    expect(stateOf(rows, 'bonds').cure).toBe('sellToTarget');
    expect(stateOf(rows, 'equity').cure).toBe('buy');
  });

  it('with «Solo versamenti» announces no sale, criterion 7', () => {
    const rows = rowsOf(R2, CONTRIBUTIONS);
    expect(stateOf(rows, 'bonds').cure).toBe('dilute');
    expect(plain(describeClassCure(stateOf(rows, 'bonds'), CONTRIBUTIONS))).toContain('la diluiscono i versamenti');
    expect(verdict(rows, CONTRIBUTIONS).headline).not.toMatch(/vendi/);
  });
});

describe('R3 — small class, exact edge (criteria 9, 10)', () => {
  it('reads the edge as in band (Azioni −5,0 on ±5)', () => {
    expect(classBandState({ difference: -5, targetPercentage: 70 }, RULE_525)).toBe('in');
    expect(stateOf(rowsOf(R3, EXCESS), 'equity').state).toBe('in');
  });

  it('sells Materie prime to half band 11,25: (13 − 11,25) / 100 × 100.000 = 1.750 €', () => {
    const commodity = stateOf(rowsOf(R3, EXCESS), 'commodity');
    expect(commodity.state).toBe('above');
    expect(commodity.excessEur).toBeCloseTo(1750, 6);
    expect(stateOf(rowsOf(R3, EXCESS), 'carry').state).toBe('below');
  });
});

describe('R4 — under the minimum order (criteria 11, 12)', () => {
  it('Materie prime: (12,6 − 11,25) / 100 × 60.000 = 810 € < 1.000 → no sale, the headline says so', () => {
    const rows = rowsOf(R4, EXCESS, 60000);
    const commodity = stateOf(rows, 'commodity');
    expect(commodity.excessEur).toBeCloseTo(810, 6);
    expect(commodity.cure).toBe('belowMinimum');
    const { headline } = verdict(rows, EXCESS);
    expect(headline).not.toMatch(/vendita alla prossima revisione/);
    expect(plain(describeClassCure(commodity, EXCESS))).toContain('sotto l\'ordine minimo di 1.000 €');
  });

  it('announces the sale with a 500 € minimum (810 ≥ 500)', () => {
    const rule: RebalanceRule = { ...EXCESS, minSaleEur: 500 };
    expect(stateOf(rowsOf(R4, rule, 60000), 'commodity').cure).toBe('sellToHalfBand');
  });
});

describe('R5 — active plan, reentry (criterion 13)', () => {
  // R2's portfolio plus 5.000 € of Azioni a month. After the first installment (M = 105.000):
  // Obbligazioni 26.000 / 105.000 = 24,76% (+4,76 ≤ 5, in); Azioni 69.000 / 105.000 = 65,71% (−4,29, in).
  const point = (index: number, month: ClassTrajectoryPoint['month'], equity: number, bonds: number): ClassTrajectoryPoint => ({
    index,
    month,
    source: index === 0 ? 'measured' : 'projected',
    byClass: {
      equity: { currentPct: equity, targetPct: 70, driftPp: equity - 70, outOfBand: Math.abs(equity - 70) > 5 },
      bonds: { currentPct: bonds, targetPct: 20, driftPp: bonds - 20, outOfBand: Math.abs(bonds - 20) > 5 },
    },
  });
  const trajectory = [point(0, 'baseline', 64, 26), point(1, '2027-01', (69000 / 105000) * 100, (26000 / 105000) * 100)];

  it('finds both classes back in band at the first installment, and the verdict announces no sale', () => {
    const reentries = findBandReentries({ trajectory, currentIndex: 1, outOfBand: ['equity', 'bonds'] });
    expect(reentries).toEqual({ equity: '2027-01', bonds: '2027-01' });
    const rows = rowsOf(R2, EXCESS, 100000, reentries);
    expect(stateOf(rows, 'bonds').cure).toBe('reenter');
    expect(stateOf(rows, 'equity').cure).toBe('reenter');
    const { headline } = verdict(rows, EXCESS);
    expect(headline).toBe('Azioni sotto e Obbligazioni sopra la banda: il piano le riporta in banda da gennaio 2027.');
    expect(headline).not.toMatch(/vendita/);
  });
});
