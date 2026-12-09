/**
 * The Cedolini verdict and notices (D-BP21), on the nine synthetic scenarios: each month's collected figure is
 * earnings − deductions (Q3); the share is collected ÷ gross, the gross being the retribuzione only (nine × 2.500,00 =
 * 22.500,00, the Lordo column's total).
 */
import { netShareOf } from '@/lib/payslips/summary/netShare';
import { describe, expect, it } from 'vitest';
import { buildExplodedYear } from '@/lib/payslips/summary/exploded';
import { buildCedoliniStrip, buildCedoliniVerdict, buildPayslipNotices, EMPTY_VERDICT } from '@/lib/payslips/summary/cedoliniNarrative';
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

describe('Cedolini verdict', () => {
  const { rows, totals } = buildExplodedYear(payslips, SCENARIO_YEAR);

  it('says the last month, the total since the first and the share on the gross', () => {
    const v = buildCedoliniVerdict(rows, totals);
    const last = rows[rows.length - 1];
    expect(v.headline).toContain('A novembre ti sono arrivati');
    const text = narrativeToText(v.sentence);
    expect(text.startsWith('Da marzo ')).toBe(true);
    expect(text).toContain('netti su');
    // 22.500,00 lordi: nine retribuzioni of 2.500,00; the share is the strip's, not the sentence's (D-BP28)
    expect(text).toMatch(/22\.?500,00/);
    expect(text).not.toContain('%');
    expect(last.collected).toBeGreaterThan(0);
  });

  it('is the empty sentence with no payslip', () => {
    expect(buildCedoliniVerdict([], totals)).toBe(EMPTY_VERDICT);
    expect(buildCedoliniStrip([], totals, netShareOf([]))).toEqual([]);
  });

  it('has three cells, the first on the last month', () => {
    const cells = buildCedoliniStrip(rows, totals, netShareOf(payslips));
    expect(cells.map((c) => c.label)).toEqual(['Netto di novembre', 'Netto da marzo', 'Netto su lordo dello stipendio']);
    expect(cells[2].value).toBe('72,6%'); // 16.333,51 / 22.500,00, D-BP28 with D-BP29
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
