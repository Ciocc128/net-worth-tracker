/**
 * BP15 «completezza AFU» (doc/buste-paga/README.md § 16.6, D-BP38): the Esploso's December and year total, the state of the
 * checks on a row, the expected lines and the values on the Cascata's bars. Figures are invented and round (rule 7); the
 * scenarios are the nine synthetic months March–November 2026, whose lines are:
 *   - `0RLM` «Retribuzione Effettiva» in every month; `4CD6` «Fondo Protez.» only in April; `4CLT` only in March.
 */
import { describe, expect, it } from 'vitest';
import { findMissingExpected, hasExpectedLine } from '@/lib/payslips/expectedLines';
import { buildPayslipNotices } from '@/lib/payslips/summary/cedoliniNarrative';
import { buildDecemberView } from '@/lib/payslips/summary/decemberRow';
import { buildExplodedYear } from '@/lib/payslips/summary/exploded';
import { buildFiscalYear } from '@/lib/payslips/summary/fiscalYear';
import type { December } from '@/lib/payslips/summary/grossFlow';
import { barValue } from '@/lib/payslips/summary/history';
import { parseExpectedInput } from '@/lib/payslips/expectedLines';
import { toCents } from '@/lib/payslips/italianNumber';
import { buildScenarios } from './fixtures/payslips/scenarios';
import type { Payslip, PayslipSettings } from '@/types/payslip';

const slips = (): Payslip[] =>
  buildScenarios().map((s, i) => ({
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

const settings = (): PayslipSettings => ({
  userId: 'u',
  employers: [{ id: 'e', name: 'Datore di prova' }],
  codeMappings: {},
  residenceByYear: {
    '2026': { region: 'Regione X', municipality: 'Comune Y', regionalBrackets: [{ upTo: null, rate: 1.5 }], municipalRate: 0.8, municipalExemptionThreshold: 10000 },
  },
});

describe('expected lines (RF-27, D-BP38)', () => {
  const all = slips();

  it('a code present every month, or a description that is part of the real one (any case), is never missing', () => {
    expect(findMissingExpected(all, { e: [{ code: '0RLM' }, { description: 'retribuzione EFF' }] })).toEqual([]);
  });

  it('a line printed only in April is missing in the other eight of the nine months', () => {
    // March, May … November: 3, 5, 6, 7, 8, 9, 10, 11.
    const [m] = findMissingExpected(all, { e: [{ code: '4CD6' }] });
    expect(m.months).toEqual([3, 5, 6, 7, 8, 9, 10, 11]);
    expect(m.year).toBe(2026);
  });

  it('the listed months narrow the check: April has it, May does not', () => {
    const [m] = findMissingExpected(all, { e: [{ code: '4CD6', months: [4, 5] }] });
    expect(m.months).toEqual([5]);
  });

  it('a month with no payslip is not reported here (that is the missing-month notice)', () => {
    expect(findMissingExpected(all, { e: [{ code: '4CD6', months: [12] }] })).toEqual([]);
  });

  it('the real case: a description with no stable code is found by its words, and missing everywhere else', () => {
    const [m] = findMissingExpected(all, { e: [{ description: 'festività non lavorata' }] });
    expect(m.months).toHaveLength(9);
    expect(hasExpectedLine(all[0].lines, { description: 'festività non lavorata' })).toBe(false);
  });

  it('says it in one notice per line and year, with the months in words', () => {
    const notices = buildPayslipNotices(all, { e: [{ code: '4CD6', months: [4, 5, 6] }] });
    const n = notices.find((x) => x.id.startsWith('expected:'))!;
    expect(n.text).toBe('Voce attesa assente: «4CD6» manca nei cedolini di maggio e giugno.');
  });

  it('another employer’s expected lines do not apply', () => {
    expect(findMissingExpected(all, { other: [{ code: '4CD6' }] })).toEqual([]);
  });

  it('the form: code or description is required, months are 1–12', () => {
    expect(parseExpectedInput('', ' ', '').error).toBeDefined();
    expect(parseExpectedInput('4CD6', '', '13').error).toBeDefined();
    expect(parseExpectedInput(' 4CD6 ', 'fondo', '7, 3 3').value).toEqual({ code: '4CD6', description: 'fondo', months: [3, 7] });
    expect(parseExpectedInput('', 'festività', '').value).toEqual({ description: 'festività' });
  });
});

describe('Esploso: the state of the checks and December (D-BP38)', () => {
  it('a row carries the checks that did not pass', () => {
    const all = slips().map((p) =>
      p.period === '2026-05' ? { ...p, checks: [{ id: 'Q3' as const, severity: 'error' as const, ok: false, message: 'x' }, { id: 'Q1' as const, severity: 'error' as const, ok: true, message: 'y' }] } : p,
    );
    const { rows } = buildExplodedYear(all, 2026);
    expect(rows.find((r) => r.period === '2026-05')!.failedChecks).toEqual([{ id: 'Q3', severity: 'error' }]);
    expect(rows.find((r) => r.period === '2026-06')!.failedChecks).toEqual([]);
  });

  const all = slips();
  const model = buildFiscalYear(all, 2026, settings());
  if (model.status !== 'ok' || !model.estimate) throw new Error('expected an estimate');
  const december: December = { last: all[all.length - 1], estimate: model.estimate, inpsRate: model.projection.inpsRate, monthlySalary: model.projection.monthlySalary };
  const { totals } = buildExplodedYear(all, 2026);
  const view = buildDecemberView(totals, december);

  it('December’s gross is the salary plus the thirteenth: 2.500,00 + 2.500,00 × 10/12 = 4.583,33', () => {
    expect(view.row.gross).toBeCloseTo(4583.33, 2);
  });

  it('the row adds up like the others: Lordo − INPS − Cassa e altre − IRPEF − Addizionali = Incassato, to the cent', () => {
    const r = view.row;
    const left = toCents(r.gross!) - toCents(r.inps!) - toCents(r.fundsAndOther!) - toCents(r.netTax!) - toCents(r.surtaxes!);
    expect(left).toBe(toCents(r.collected!));
  });

  it('the collected net is the engine’s December net within a cent', () => {
    expect(Math.abs(view.row.collected! - model.estimate!.decemberNet)).toBeLessThanOrEqual(0.011);
  });

  it('the year total is the nine months plus December: gross 22.500,00 + 4.583,33 = 27.083,33', () => {
    expect(totals.gross).toBe(22500);
    expect(view.yearTotals.gross).toBeCloseTo(27083.33, 2);
    expect(toCents(view.yearTotals.collected!)).toBe(toCents(totals.collected) + toCents(view.row.collected!));
  });

  it('IRPEF lorda and detrazioni are not estimated: «—» in the row and in the total, never a sum with a hole', () => {
    expect(view.row.grossTax).toBeNull();
    expect(view.row.deductions).toBeNull();
    expect(view.yearTotals.grossTax).toBeNull();
    expect(view.yearTotals.deductions).toBeNull();
  });
});

describe('Cascata: the value on a bar', () => {
  it('whole euros, a deduction with its minus, an addition with a plus', () => {
    expect(barValue(16333.51, true)).toBe('16.334'); // 5 digits: grouped under any ICU (4-digit grouping differs, see e2e-emulatori)
    expect(barValue(-229.75, false)).toBe('-230');
    expect(barValue(240, false)).toBe('+240');
  });
});
