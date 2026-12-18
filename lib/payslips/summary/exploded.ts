/**
 * The «Esploso» of the Cedolini tab (doc/buste-paga/README.md § 11.3, D-BP18): one row per month, the payslip taken apart
 * so that the row ADDS UP — Lordo − INPS − Cassa e altre − IRPEF − Addizionali − Una tantum = Incassato.
 *
 * ONE gross and ONE IRPEF (D-BP29, § 16.4 R1): the further deduction of L. 207/2024 is a deduction from the tax, even
 * though Intesa pays it as an earning (/4W7). So the gross is the retribuzione alone and the IRPEF is the net tax of row M
 * MINUS the further deduction of the month; the collected net does not change.
 *
 * Everything is whole cents (D-BP10). The columns are derived from the saved payslip, never stored (D-BP9):
 *   - `gross`      the earnings lines minus the further deduction: the retribuzione,
 *   - `further`    the `furtherDeduction` earnings line (/4W7 on Intesa), kept for the detail; inside `deductions`,
 *   - `inps`       `totals.socialSecurity`,
 *   - `grossTax`   `fiscal.M.grossTax` (+ the conguaglio row C's, § 21.5 R13),
 *   - `deductions` `fiscal.M.totalDeductions` (+ row C's) + `further` (art. 13 and the further deduction),
 *   - `netTax`     the effective IRPEF: `fiscal.M.netTax` + `fiscal.C.netTax` − `further` (can be negative in a month with
 *                  almost no tax, or with a refund in the conguaglio),
 *   - `surtaxes`   `totals.fiscal − fiscal.M.netTax − fiscal.C.netTax` (the fiscal total is IRPEF netta M + C + addizionali,
 *                  Q10: the printed net tax, before the further deduction),
 *   - `oneOff`     the deduction lines of category `equityPlanTax` (the plan's withheld tax),
 *   - `fundsAndOther` the rest of `totals.deductions` (funds, health, other deductions): a residual, so the row
 *                  cannot drift from the printed totals,
 *   - `net`        the printed `netPay`,
 *   - `offPayslip` what reached the person beside the payslip (`Payslip.offPayslip`, D-BP30): the Sell to Cover refund,
 *   - `collected`  `netPay − netIncapacity` = earnings − deductions (Q3), PLUS `offPayslip` (§ 16.4 R2: the month's
 *                  collected includes the refund); negative when the account was debited.
 * So the row adds up as Lordo − INPS − Cassa e altre − IRPEF − Addizionali − Una tantum + Fuori busta = Incassato.
 * Two payslips of one period (a supplementary one, D-BP14) are SUMMED into the month.
 */
import type { CheckId, Payslip } from '@/types/payslip';
import { toCents } from '../italianNumber';
import { offPayslipCents } from './equityPlan';

export interface ExplodedRow {
  period: string; // 'YYYY-MM'
  /** Payslip ids behind the row (more than one with a supplementary payslip). */
  payslipIds: string[];
  gross: number;
  further: number;
  inps: number;
  fundsAndOther: number;
  grossTax: number;
  deductions: number;
  netTax: number;
  surtaxes: number;
  oneOff: number;
  net: number;
  offPayslip: number;
  collected: number;
  /** D-BP38: the checks of the payslips behind the row that did not pass (an `error` ones apart), for the row's sign. */
  failedChecks: { id: CheckId; severity: 'error' | 'warning' }[];
}

export type ExplodedTotals = Omit<ExplodedRow, 'period' | 'payslipIds' | 'failedChecks'>;

/** The money fields: everything of a row but its identity and its checks. */
const FIELDS = [
  'gross',
  'further',
  'inps',
  'fundsAndOther',
  'grossTax',
  'deductions',
  'netTax',
  'surtaxes',
  'oneOff',
  'net',
  'offPayslip',
  'collected',
] as const;

type Field = (typeof FIELDS)[number];

const sumLines = (p: Payslip, pick: (l: Payslip['lines'][number]) => boolean) =>
  p.lines.filter((l) => l.amount !== undefined && pick(l)).reduce((s, l) => s + toCents(l.amount ?? 0), 0);

/** One payslip in cents. */
export function explodePayslip(p: Payslip): Record<Field, number> {
  const t = p.totals;
  const further = sumLines(p, (l) => l.column === 'earning' && l.category === 'furtherDeduction');
  const earnings = toCents(t.earnings);
  // § 21.5 R13: the conguaglio row C (December, or a January/February with the year before's) is withheld in the month: it
  // belongs to the IRPEF columns, never to the surtaxes (Q10: fiscal total = net tax M + net tax C + surtaxes).
  const C = p.fiscal.C;
  const printedNetTax = toCents(p.fiscal.M?.netTax ?? 0) + toCents(C?.netTax ?? 0);
  const fiscalTotal = toCents(t.fiscal);
  const inps = toCents(t.socialSecurity);
  const oneOff = sumLines(p, (l) => l.column === 'deduction' && l.category === 'equityPlanTax');
  const deductions = toCents(t.deductions);
  const offPayslip = offPayslipCents(p);
  return {
    gross: earnings - further,
    further,
    inps,
    fundsAndOther: deductions - inps - fiscalTotal - oneOff,
    grossTax: toCents(p.fiscal.M?.grossTax ?? 0) + toCents(C?.grossTax ?? 0),
    deductions: toCents(p.fiscal.M?.totalDeductions ?? 0) + toCents(C?.totalDeductions ?? 0) + further,
    netTax: printedNetTax - further,
    surtaxes: fiscalTotal - printedNetTax,
    oneOff,
    net: toCents(t.netPay),
    offPayslip,
    collected: toCents(t.netPay) - toCents(t.netIncapacity) + offPayslip,
  };
}

/** The months of `year`, oldest first. Amounts in EUROS (two decimals), summed in cents. */
export function buildExplodedYear(payslips: readonly Payslip[], year: number): { rows: ExplodedRow[]; totals: ExplodedTotals } {
  const byPeriod = new Map<string, Payslip[]>();
  for (const p of payslips) {
    if (!p.period.startsWith(`${year}-`)) continue;
    (byPeriod.get(p.period) ?? byPeriod.set(p.period, []).get(p.period)!).push(p);
  }
  const rows: ExplodedRow[] = [...byPeriod.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, list]) => {
      const acc = Object.fromEntries(FIELDS.map((f) => [f, 0])) as Record<Field, number>;
      for (const p of list) {
        const one = explodePayslip(p);
        for (const f of FIELDS) acc[f] += one[f];
      }
      const failedChecks = list.flatMap((p) => p.checks.filter((c) => !c.ok).map((c) => ({ id: c.id, severity: c.severity })));
      const row = { period, payslipIds: list.map((p) => p.id), failedChecks } as ExplodedRow;
      for (const f of FIELDS) row[f] = acc[f] / 100;
      return row;
    });
  const totals = Object.fromEntries(
    FIELDS.map((f) => [f, rows.reduce((s, r) => s + toCents(r[f]), 0) / 100]),
  ) as ExplodedTotals;
  return { rows, totals };
}

/** The years that have at least one payslip, newest first. */
export function payslipYears(payslips: readonly Payslip[]): number[] {
  return [...new Set(payslips.map((p) => Number(p.period.slice(0, 4))))].sort((a, b) => b - a);
}
