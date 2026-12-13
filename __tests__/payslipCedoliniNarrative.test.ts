/**
 * The Cedolini verdict and notices (D-BP21), on the nine synthetic scenarios: each month's collected figure is
 * earnings − deductions (Q3); the share is collected ÷ gross, the gross being the retribuzione only (nine × 2.500,00 =
 * 22.500,00, the Lordo column's total).
 */
import { netShareOf } from '@/lib/payslips/summary/netShare';
import { describe, expect, it } from 'vitest';
import { buildExplodedYear } from '@/lib/payslips/summary/exploded';
import { buildCedoliniVerdict, buildPayslipNotices, EMPTY_VERDICT, selectCedoliniStrip, type SalaryFigures } from '@/lib/payslips/summary/cedoliniNarrative';
import { buildGrossFlow } from '@/lib/payslips/summary/grossFlow';
import { buildBenefits } from '@/lib/payslips/summary/history';
import { formatStripFigure, validateStrip } from '@/lib/utils/verdictStrip';
import { narrativeToText } from '@/lib/utils/narrative';
import { SCENARIO_YEAR, buildScenarios } from './fixtures/payslips/scenarios';
import type { Payslip } from '@/types/payslip';

const payslips: Payslip[] = buildScenarios().map((s, i) => ({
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

/** U1: the salary's net is `GrossFlow.salaryNet` (the net on the payslips + the plan's taxes) from the start of the year. */
const nb = (t: string) => t.replace(/\u00a0/g, ' ');
const salaryOf = (list: Payslip[]): SalaryFigures => ({
  net: buildGrossFlow(list, SCENARIO_YEAR).salaryNet,
  share: netShareOf(list).share,
  benefits: buildBenefits(list, SCENARIO_YEAR)!.total,
});

describe('Cedolini verdict (U1)', () => {
  const { rows, totals } = buildExplodedYear(payslips, SCENARIO_YEAR);
  const salary = salaryOf(payslips);

  it('says the two nets by their names: what arrived, what the salary yielded, over the gross, and the share', () => {
    const v = buildCedoliniVerdict(rows, totals, salary);
    expect(v.headline).toBe(`A novembre ti sono arrivati ${rows[rows.length - 1].collected.toLocaleString('it-IT', { useGrouping: 'always', style: 'currency', currency: 'EUR' })}.`);
    // Collected 13.833,51 (Esploso); the plan's tax withheld in July, 2.500,00, comes back: 13.833,51 + 2.500,00 = 16.333,51;
    // gross 9 × 2.500,00 = 22.500,00; 16.333,51 / 22.500,00 = 72,59% → 72,6%.
    expect(nb(narrativeToText(v.sentence))).toBe(
      'Da marzo hai incassato 13.833,51 €; lo stipendio ha reso 16.333,51 € netti su 22.500,00 € lordi, il 72,6%.',
    );
  });

  it('says the net once when the two coincide (no plan) and drops the share without a gross', () => {
    const same = buildCedoliniVerdict(rows, totals, { net: totals.collected, share: 80, benefits: null });
    expect(nb(narrativeToText(same.sentence))).toBe('Da marzo hai incassato 13.833,51 € netti su 22.500,00 € lordi, il 80,0%.');
    const noShare = buildCedoliniVerdict(rows, totals, { ...salary, share: null });
    expect(narrativeToText(noShare.sentence)).not.toContain('%');
  });

  it('is the empty sentence with no payslip', () => {
    expect(buildCedoliniVerdict([], totals, salary)).toBe(EMPTY_VERDICT);
    expect(selectCedoliniStrip([], totals, salary)).toEqual([]);
  });

  it('has four cells, each opening its own section, the first THE tile (D-BU5)', () => {
    const cells = selectCedoliniStrip(rows, totals, salary);
    expect(cells.map((c) => c.label)).toEqual(['Incassato da marzo', 'Netto dello stipendio', 'Netto su lordo', 'Benefit']);
    expect(cells.map((c) => c.opens)).toEqual(['bustepaga-esploso', 'bustepaga-lordo', 'bustepaga-aliquote', 'bustepaga-benefit']);
    expect(validateStrip(cells, ['bustepaga-esploso', 'bustepaga-lordo', 'bustepaga-aliquote', 'bustepaga-benefit'])).toEqual([]);
    // 13.833,51 · 16.333,51 · 72,6% · benefits 1.000,00 + 675,00 + 1.305,00 + TFR 1.666,71 + plan 3.000,00 = 7.646,71.
    // The cells are wider than nine characters, so the strip prints them in whole euros (the tile keeps the cents).
    // (the fourth, 7.646,71, is nine characters or ten depending on the ICU's grouping of four digits: its value is held below)
    expect(cells.slice(0, 3).map((c) => nb(formatStripFigure(c)!.text))).toEqual(['13.834 €', '16.334 €', '72,6%']);
    expect(cells.map((c) => c.value)).toEqual([13833.51, 16333.51, expect.closeTo(72.59, 2), 7646.71]);
  });
});

describe('payslip notices', () => {
  it('says the incapacity of July: net 0,00 and 682,83 debited', () => {
    const notices = buildPayslipNotices(payslips);
    const july = notices.find((n) => n.id.startsWith('incapacity'));
    expect(july?.text).toMatch(/^Luglio: /);
    expect(july?.text).toMatch(/682,83/);
  });

  it('lists the missing months between the first and last payslip of a year', () => {
    const without = payslips.filter((p) => p.period !== '2026-05' && p.period !== '2026-06');
    const missing = buildPayslipNotices(without).find((n) => n.id.startsWith('missing'));
    expect(missing?.text).toBe('Mancano i cedolini di maggio e giugno.');
  });

  it('names an unclassified line and a failed check', () => {
    const [a] = payslips;
    const bad: Payslip = {
      ...a,
      lines: [...a.lines, { code: 'ZZ99', description: 'Voce nuova', category: 'unclassified', oneOff: false, amount: 1, column: 'earning' }],
      checks: [{ id: 'Q3', severity: 'error', ok: false, message: 'x' }],
    };
    const ids = buildPayslipNotices([bad]).map((n) => n.id);
    expect(ids).toContain(`unclassified:${a.id}`);
    expect(ids).toContain(`checks:${a.id}`);
  });
});
