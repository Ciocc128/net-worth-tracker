/**
 * The default surtaxes of BP14 (doc/buste-paga/README.md § 16.4 R7, § 16.5, § 16.8 E13–E15; D-BP36, D-BP37). Public rates of
 * the 2026 dataset, invented incomes; every expected figure worked out by hand in the comment beside it.
 */
import { describe, expect, it } from 'vitest';
import { TAX_YEAR_2026 } from '@/lib/payslips/tax/years/2026';
import {
  estimateSurtaxes,
  municipalSurtaxRaw,
  regionalSurtaxRaw,
  resolveResidence,
  surtaxDatasetFor,
  surtaxPresets,
} from '@/lib/payslips/tax/surtaxes';
import { SURTAX_DATASETS } from '@/lib/payslips/tax/surtaxes/dataset';
import { marginalJumps, keptPer100 } from '@/lib/payslips/tax/marginalRate';
import { describeJump, suggestFirstYearOfWork } from '@/lib/payslips/summary/fiscalYear';
import { describeMunicipalRates, describeRegionalRates } from '@/lib/payslips/summary/surtaxText';
import { round2 } from '@/lib/payslips/tax/formulas';
import { buildScenarios } from './fixtures/payslips/scenarios';
import type { Payslip } from '@/types/payslip';

const P = TAX_YEAR_2026;
const at = (code: string, year = 2026) => resolveResidence({ preset: code }, year)!;
const TORINO = at('L219');
const ROMA = at('H501');
const MILANO = at('F205');
const PADOVA = at('G224');
const NET_TAX = 5000; // any IRPEF due > 0

describe('the 2026 dataset', () => {
  it('has the five municipalities, each in its region, with sources, act, date and status', () => {
    const d = SURTAX_DATASETS[2026];
    expect(Object.keys(d.municipalities).sort()).toEqual(['A662', 'F205', 'G224', 'H501', 'L219']);
    for (const m of Object.values(d.municipalities)) {
      expect(d.regions[m.regionId], m.name).toBeDefined();
      expect(m.sources.every((u) => u.startsWith('https://'))).toBe(true);
      expect(m.act.length).toBeGreaterThan(0);
      expect(m.collectedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(m.rate === undefined).toBe(m.brackets !== undefined); // one of the two
    }
    for (const r of Object.values(d.regions)) {
      expect(r.brackets[r.brackets.length - 1].upTo).toBeNull();
      expect(r.sources.every((u) => u.startsWith('https://'))).toBe(true);
    }
  });

  it('§ 16.5: Piemonte 2,68% on 15–28k, Veneto 1,23% flat, Lazio with its two rules; Roma, Bari, Milano, Torino verified by the MEF confirmation (D-BP41)', () => {
    const d = SURTAX_DATASETS[2026];
    expect(d.regions.piemonte.brackets.map((b) => b.rate)).toEqual([1.62, 2.68, 3.31, 3.33]);
    expect(d.regions.veneto.brackets).toEqual([{ upTo: null, rate: 1.23 }]);
    expect(d.regions.lazio.rules).toEqual([
      { kind: 'flatBelow', upTo: 28000, rate: 1.73 },
      { kind: 'deduction', from: 28000, to: 30000, amount: 60 },
    ]);
    expect(Object.values(d.regions).every((r) => r.status === 'verified')).toBe(true);
    expect(['A662', 'F205', 'H501', 'L219'].map((c) => d.municipalities[c].status)).toEqual(Array(4).fill('verified'));
    expect(d.municipalities.G224.status).toBe('verified');
    expect(ROMA.preset?.presumed).toBe(false);
    expect(PADOVA.preset?.presumed).toBe(false);
  });

  it('the picker lists them by name with their region', () => {
    expect(surtaxPresets(2026).map((p) => `${p.label} · ${p.region}`)).toEqual([
      'Bari · Puglia',
      'Milano · Lombardia',
      'Padova · Veneto',
      'Roma · Lazio',
      'Torino · Piemonte',
    ]);
  });

  it('a year without a file uses the closest earlier one, and says so', () => {
    expect(surtaxDatasetFor(2026).fallbackFrom).toBeUndefined();
    expect(surtaxDatasetFor(2027).fallbackFrom).toBe(2026);
    expect(at('L219', 2027).preset?.fallbackFrom).toBe(2026);
    expect(resolveResidence({ preset: 'XXXX' }, 2026)).toBeUndefined();
  });
});

describe('residence saved by reference or by hand (D-BP36)', () => {
  const manual = {
    region: 'Regione di prova',
    municipality: 'Comune di prova',
    regionalBrackets: [{ upTo: null, rate: 1.5 }],
    municipalRate: 0.8,
    municipalExemptionThreshold: 10000,
  };
  it('the shape saved before BP14 and `{ manual }` read the same', () => {
    const legacy = resolveResidence(manual, 2026)!;
    const wrapped = resolveResidence({ manual }, 2026)!;
    expect(legacy).toEqual(wrapped);
    expect(legacy.origin).toBe('manual');
    expect(legacy.preset).toBeUndefined();
    expect(legacy.rates).toEqual({ regionalBrackets: [{ upTo: null, rate: 1.5 }], municipalRate: 0.8, municipalExemptionThreshold: 10000 });
  });
  it('a preset follows the dataset and carries the first year of work', () => {
    const r = resolveResidence({ preset: 'L219', firstYearOfWork: true }, 2026)!;
    expect(r.origin).toBe('preset');
    expect(r.municipality).toBe('Torino');
    expect(r.region).toBe('Piemonte');
    expect(r.firstYearOfWork).toBe(true);
    expect(r.rates.municipalBrackets).toEqual(SURTAX_DATASETS[2026].municipalities.L219.brackets);
  });
});

describe('E13 — Torino-Piemonte 2026, R = 40.000', () => {
  // regional 15.000 × 1,62% + 13.000 × 2,68% + 12.000 × 3,31% = 243,00 + 348,40 + 397,20 = 988,60
  // municipal (11.790 passed, progressive on the whole income) 28.000 × 0,8% + 12.000 × 1,1% = 224,00 + 132,00 = 356,00
  // advance 356,00 × 30% = 106,80 in 9: 8 × 11,87 + 11,84; balance 988,60 + 356,00 = 1.344,60 in 11: 10 × 122,24 + 122,20
  const r = estimateSurtaxes(40000, NET_TAX, TORINO, 0, P);
  if (r.status !== 'ok') throw new Error(r.status);
  it('regional, municipal and the advance', () => {
    expect(r.regional).toBe(988.6);
    expect(r.municipal).toBe(356);
    expect(r.nextAdvance).toBe(106.8);
  });
  it('the installments to the cent', () => {
    expect(r.advanceInstallments.map((x) => x.amount)).toEqual([...Array(8).fill(11.87), 11.84]);
    expect(r.advanceInstallments[0].period).toBe('2027-03');
    expect(r.balanceInstallments.map((x) => x.amount)).toEqual([...Array(10).fill(122.24), 122.2]);
    expect(r.balanceInstallments[10].period).toBe('2027-11');
  });
});

describe('E14 — Lazio 2026', () => {
  it('R = 27.000: 1,73% on everything = 467,10', () => expect(round2(regionalSurtaxRaw(27000, ROMA.rates))).toBe(467.1));
  it('R = 28.000 still flat: 484,40', () => expect(round2(regionalSurtaxRaw(28000, ROMA.rates))).toBe(484.4));
  it('R = 29.000: 15.000 × 1,73% + 14.000 × 3,33% − 60 = 259,50 + 466,20 − 60,00 = 665,70', () =>
    expect(round2(regionalSurtaxRaw(29000, ROMA.rates))).toBe(665.7));
  it('R = 30.000 still with the deduction: 259,50 + 499,50 − 60 = 699,00', () => expect(round2(regionalSurtaxRaw(30000, ROMA.rates))).toBe(699));
  it('R = 31.000: 259,50 + 532,80 = 792,30, no deduction', () => expect(round2(regionalSurtaxRaw(31000, ROMA.rates))).toBe(792.3));
  it('Roma: 0,9% on everything above 14.000, nothing at or below', () => {
    expect(municipalSurtaxRaw(14000, ROMA.rates)).toBe(0);
    expect(round2(municipalSurtaxRaw(14001, ROMA.rates))).toBe(126.01);
  });
});

describe('other cities (public rates, invented incomes)', () => {
  it('Lombardia, R = 40.000: 184,50 + 205,40 + 206,40 = 596,30', () => expect(round2(regionalSurtaxRaw(40000, MILANO.rates))).toBe(596.3));
  it('Milano: a threshold, not an allowance — 0 at 22.000, 24.000 × 0,8% = 192,00 at 24.000', () => {
    expect(municipalSurtaxRaw(22000, MILANO.rates)).toBe(0);
    expect(round2(municipalSurtaxRaw(24000, MILANO.rates))).toBe(192);
  });
  it('Padova-Veneto, R = 40.000: municipal 218,40 + 94,80 = 313,20; regional 40.000 × 1,23% = 492,00', () => {
    expect(round2(municipalSurtaxRaw(40000, PADOVA.rates))).toBe(313.2);
    expect(round2(regionalSurtaxRaw(40000, PADOVA.rates))).toBe(492);
  });
  it('Bari: 0 at 15.000, 0,8% on everything above', () => {
    const bari = at('A662');
    expect(municipalSurtaxRaw(15000, bari.rates)).toBe(0);
    expect(round2(municipalSurtaxRaw(20000, bari.rates))).toBe(160);
  });
  it('no IRPEF due, no surtax', () => {
    const r = estimateSurtaxes(40000, 0, TORINO, 0, P);
    if (r.status !== 'ok') throw new Error(r.status);
    expect(r.regional + r.municipal + r.nextAdvance).toBe(0);
  });
});

describe('the advance of next year (D.Lgs. 360/1998 art. 1 c. 4, PA8)', () => {
  it('moving from Torino to Milano on 1 January 2027: the advance goes to Milano, with its 2026 rate', () => {
    // 40.000 > 23.000 → 40.000 × 0,8% = 320,00; × 30% = 96,00. The 2026 balance stays Torino's.
    const r = estimateSurtaxes(40000, NET_TAX, TORINO, 0, P, resolveResidence({ preset: 'F205' }, 2026));
    if (r.status !== 'ok') throw new Error(r.status);
    expect(r.municipal).toBe(356);
    expect(r.nextAdvance).toBe(96);
    expect(r.advanceMunicipality).toBe('Milano');
  });
  it('the advance paid in the year is taken off the municipal balance', () => {
    const r = estimateSurtaxes(40000, NET_TAX, TORINO, 100, P);
    if (r.status !== 'ok') throw new Error(r.status);
    expect(r.municipalBalance).toBe(256);
    expect(r.advanceMunicipality).toBeUndefined();
  });
});

describe('E15 — first year of work (D-BP37)', () => {
  it('the flag comes from the residence, not from an advance at zero', () => {
    const first = estimateSurtaxes(40000, NET_TAX, resolveResidence({ preset: 'L219', firstYearOfWork: true }, 2026), 0, P);
    const notFirst = estimateSurtaxes(40000, NET_TAX, TORINO, 0, P);
    if (first.status !== 'ok' || notFirst.status !== 'ok') throw new Error('status');
    expect(first.firstYear).toBe(true);
    expect(notFirst.firstYear).toBe(false);
    // next year's installments are computed all the same
    expect(first.balanceInstallments).toEqual(notFirst.balanceInstallments);
  });

  function payslips(): Payslip[] {
    return buildScenarios().map((s, i) => ({
      ...s.expected,
      id: `p${i}`,
      userId: 'u',
      accountId: 'u',
      employerId: 'e',
      sequence: 1,
      parser: 'intesa-sanpaolo@1',
      fieldSources: {},
      manualEdits: {},
      checks: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
  }
  /** The scenarios with no surtax withheld: the fiscal total is the printed net IRPEF alone. */
  const withoutSurtaxes = () => payslips().map((p) => ({ ...p, totals: { ...p.totals, fiscal: p.fiscal.M?.netTax ?? 0 } }));
  const year = Number(payslips()[0].period.slice(0, 4));

  it('is proposed when the year withheld no surtax and there is no payslip of the year before', () => {
    expect(suggestFirstYearOfWork(withoutSurtaxes(), year)).toBe(true);
  });
  it('is not proposed when a surtax was withheld, or with a payslip of the year before, or without payslips', () => {
    expect(suggestFirstYearOfWork(payslips(), year)).toBe(false);
    const before = { ...withoutSurtaxes()[0], id: 'old', period: `${year - 1}-12` };
    expect(suggestFirstYearOfWork([...withoutSurtaxes(), before], year)).toBe(false);
    expect(suggestFirstYearOfWork(withoutSurtaxes(), year + 1)).toBe(false);
  });
});

describe('the Lazio rule in the marginal (§ 16.4 R5)', () => {
  const ctx = { inpsRate: 0.0919, residence: ROMA };
  // At 28.000,01 the regional surtax goes from 484,40 to 15.000 × 1,73% + 13.000,01 × 3,33% − 60 = 632,40: −148,00. The jump
  // also carries 0,19 € of art. 13 just past 28.000: (50.000 − 28.000,01) / 22.000 truncated to four decimals is 0,9999, so
  // the deduction is 1.909,81 instead of 1.910,00 (TUIR art. 13 c. 6). Total −148,19.
  it('a jump at 28.000 (the flat rate ends: −148,00, plus 0,19 of art. 13) and at 30.000 (the deduction ends: −60,00)', () => {
    const jumps = marginalJumps(P, ctx);
    const at28 = jumps.find((j) => j.R === 28000);
    const at30 = jumps.find((j) => j.R === 30000);
    expect(at28?.cause).toBe('regionalFlatEnd');
    expect(at28?.kept).toBe(-148.19);
    expect(at30?.cause).toBe('regionalDeductionOut');
    expect(at30?.kept).toBe(-60);
    expect(describeJump(at28!)).toBe('oltre 28.000 €: −148,19 € (finisce l’aliquota regionale unica: valgono gli scaglioni)');
  });
  it('the slope across 28.000 is the slope, not a peak', () => {
    const k = keptPer100(27500, P, ctx);
    expect(k.kept).toBeGreaterThan(0);
    expect(k.kept).toBeLessThan(100);
    // the window 27.500–28.409 crosses 28.000: with the jump taken out, the surtax part stays a few euros
    expect(k.surtaxes!).toBeLessThan(5);
  });
});

describe('the rates in words', () => {
  it('regional and municipal', () => {
    expect(describeRegionalRates(SURTAX_DATASETS[2026].regions.veneto)).toBe('1,23% su tutto il reddito');
    expect(describeRegionalRates(SURTAX_DATASETS[2026].regions.lazio)).toBe(
      '1,73% fino a 15.000 €, 3,33% fino a 28.000 €, 3,33% fino a 50.000 €, 3,33% oltre; con un reddito fino a 28.000 € il 1,73% su tutto; oltre 28.000 € e fino a 30.000 € una detrazione di 60 € l’anno',
    );
    expect(describeMunicipalRates(SURTAX_DATASETS[2026].municipalities.H501)).toBe(
      '0,90%; esente fino a 14.000 €, oltre si paga su tutto il reddito',
    );
  });
});
