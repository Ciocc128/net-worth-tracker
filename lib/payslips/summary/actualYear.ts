/**
 * The year as December printed it (doc/buste-paga/README.md § 21.5 R10, R11, D-BP64): the consuntivo that replaces the estimate
 * once December's payslip is in, and the November estimate kept beside it as one row of control.
 *
 * R10 — THE CAUSES ON THE PRINTED FIGURES. The saldo of December is what December withheld (`actualSettlement`: net tax M + C −
 * the further deduction paid in December, plus a later row C confirmed as this year's). It splits into the same three causes of
 * the estimate (§ 16.4 R3), here read from the payslip so that they add up to the saldo BY CONSTRUCTION:
 *   1. Equity plan: the extra IRPEF by brackets the plan causes, `grossTax(R) − grossTax(R − T + recalc)`, against the tax
 *      withheld on it (D-PA4). The one formula row: the plan's tax is withheld at a flat rate, the brackets are the law's.
 *   2. Deductions recovered: what the conguaglio gave back or took in deductions, −(row C's deductions + the further deduction's
 *      own conguaglio). The latter is the further-deduction line that December prints for the first time in the year (`/4Y8` on
 *      Intesa, beside the monthly `/4W7`).
 *   3. December and the thirteenth: the rest. December's ordinary IRPEF (the thirteenth inside it, at the payroll's monthly rate)
 *      plus the conguaglio of the gross tax, without the plan's share.
 * With the formulas instead of the printed figures (breakdownSettlement on R) every gap between the law and the payroll would land
 * in «Arrotondamenti e altro»; here that row is zero.
 *
 * R11 — DECEMBER'S NET. The November estimate (`estimate.decemberParts`) against December's printed net, column by column of the
 * Esploso, and by name every deduction line of December the estimate did not hold. The items add up to the gap to the cent.
 *
 * Pure; never stored (D-BP76: the estimate is recomputed with today's engine). Signs: the engine's (+ = withheld) for the
 * settlement, the net's own (+ = more in the pocket) for the net.
 */
import type { Payslip, PayslipLine, TaxYearParams } from '@/types/payslip';
import { lineAmount, toCents } from '../italianNumber';
import { grossTax, netTaxDue } from '../tax/formulas';
import { sortPayslips } from '../tax/projection';
import { actualSettlement, laterSettlements, type SettlementEstimate } from '../tax/settlement';
import type { SettlementBreakdown } from '../tax/settlementBreakdown';
import { explodePayslip } from './exploded';

export interface ActualYear {
  /** R = row A + row C (+ a later row C confirmed as this year's). */
  R: number;
  /** Days of row A of December. */
  days: number;
  /** The year's IRPEF as printed: gross tax, deductions (art. 13 and the others of the fiscal row), further deduction, net. */
  due: { grossTax: number; deductions: number; further: number; net: number };
  /** The tax borne before December's payslip: `due.net − december`. */
  borne: number;
  /** The saldo of December (engine sign: + = withheld): December's IRPEF with the conguaglio, a later row C included. */
  december: number;
  /** The conguaglio alone (engine sign): the row C's net tax minus the further deduction's conguaglio. */
  settlement: number;
  /** The further deduction's own conguaglio (the line December prints for the first time). */
  furtherSettlement: number;
  /** False when no payslip of the year printed a conguaglio: `december` is then only December's ordinary IRPEF. */
  hasConguaglio: boolean;
  /** The periods of the later payslips whose row C is inside (R1 of § 20.4). */
  laterPeriods: string[];
  /** The three causes, in the estimate's shape (`buildCauses` reads it); `residual` is 0. */
  breakdown: SettlementBreakdown;
  /** Null without the November estimate (a year that starts in December). */
  net: DecemberNetComparison | null;
}

export type NetItemId = 'salary' | 'thirteenth' | 'inps' | 'funds' | 'irpef' | 'surtaxes' | 'incapacity' | `line:${string}`;

export interface NetItem {
  id: NetItemId;
  label: string;
  /** The item's effect on the net, real − estimated (+ = more in the pocket than estimated). */
  gap: number;
}

export interface DecemberNetComparison {
  estimated: number;
  real: number;
  /** real − estimated. */
  gap: number;
  /** The items with a gap, in the Esploso's order; they add up to `gap` to the cent. */
  items: NetItem[];
}

const sumC = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const linesOf = (p: Payslip, pick: (l: PayslipLine) => boolean) => p.lines.filter((l) => l.amount !== undefined && pick(l));
const sumLines = (ps: readonly Payslip[], pick: (l: PayslipLine) => boolean) => sumC(ps.flatMap((p) => linesOf(p, pick).map((l) => toCents(lineAmount(l)))));

/** Intesa's monthly further deduction: ordinary pay of its month, never a conguaglio (that is `/4Y8`). */
const ORDINARY_FURTHER_CODE = '/4W7';

/**
 * The further deduction's conguaglio, in cents: December's further-deduction lines whose code no payslip of the year before
 * December carries, the ordinary one aside (it can appear for the first time in December). With no payslip before December
 * nothing is a conguaglio.
 */
export function furtherSettlementCents(inYear: readonly Payslip[], year: number): number {
  const before = inYear.filter((p) => p.period < `${year}-12`);
  if (before.length === 0) return 0;
  const codes = new Set(before.flatMap((p) => linesOf(p, (l) => l.category === 'furtherDeduction').map((l) => l.code)));
  const december = inYear.filter((p) => p.period === `${year}-12`);
  return sumLines(december, (l) => l.category === 'furtherDeduction' && l.code !== ORDINARY_FURTHER_CODE && !codes.has(l.code));
}

/**
 * R10 + R11. `inYear` are the year's payslips as the Anno fiscale reads them (a prior row C taken off); `all` every saved payslip
 * (the later row C confirmed as this year's is read from them). Null without December.
 */
export function buildActualYear(
  inYear: readonly Payslip[],
  all: readonly Payslip[],
  year: number,
  params: TaxYearParams,
  estimate: SettlementEstimate | null,
): ActualYear | null {
  const slips = sortPayslips(inYear);
  const december = slips.filter((p) => p.period === `${year}-12`);
  if (december.length === 0) return null;
  const last = december[december.length - 1];
  const later: Payslip[] = laterSettlements(all, year);
  const withC = [...december, ...later];
  const C = (pick: (c: NonNullable<Payslip['fiscal']['C']>) => number) => sumC(withC.map((p) => (p.fiscal.C ? toCents(pick(p.fiscal.C)) : 0)));

  const Rc = toCents(last.fiscal.A?.taxable ?? 0) + C((c) => c.taxable);
  const days = last.deductions.A?.days ?? 0;
  const grossC = toCents(last.fiscal.A?.grossTax ?? 0) + C((c) => c.grossTax);
  const deductionsC = toCents(last.fiscal.A?.totalDeductions ?? 0) + C((c) => c.totalDeductions);
  const furtherC = sumLines(slips, (l) => l.category === 'furtherDeduction');
  const netC = toCents(last.fiscal.A?.netTax ?? 0) + C((c) => c.netTax) - furtherC;
  const decemberC = toCents(actualSettlement([...slips, ...later], year));
  const furtherSettlement = furtherSettlementCents(slips, year);
  const settlementC = C((c) => c.netTax) - furtherSettlement;

  // 1. The plan: its taxable net of December's recalculation (9R62 takes back part of it, and of the taxable).
  const R = Rc / 100;
  const planTaxable = sumLines(slips, (l) => l.category === 'equityPlanTaxable') / 100;
  const recalc = sumLines(slips, (l) => l.category === 'equityPlanRecalc') / 100;
  const planTax = sumLines(slips, (l) => l.category === 'equityPlanTax');
  const planNet = planTaxable > 0 ? planTaxable - recalc : 0;
  const bracketC = planNet > 0 ? toCents(grossTax(R, params) - grossTax(R - planNet, params)) : 0;
  const equityPlan = planNet > 0 ? bracketC - planTax : 0;
  const planCost = planNet > 0 ? toCents(netTaxDue(R, days, params).net - netTaxDue(R - planNet, days, params).net) : 0;
  // 2. What the conguaglio moved in the deductions (+ given = less withheld).
  const deductions = -(C((c) => c.totalDeductions) + furtherSettlement);
  // 3. The rest: December's ordinary IRPEF and the conguaglio of the gross tax, without the plan.
  const rest = decemberC - equityPlan - deductions;

  const breakdown: SettlementBreakdown = {
    equityPlan: equityPlan / 100,
    deductions: deductions / 100,
    decemberAndThirteenth: rest / 100,
    // D-BP82: December's own IRPEF is the saldo less the conguaglio.
    decemberTax: (decemberC - settlementC) / 100,
    residual: 0,
    unexplained: false,
    planCost: planCost / 100,
    planBracketTax: bracketC / 100,
    planTax: planTax / 100,
  };

  return {
    R,
    days,
    due: { grossTax: grossC / 100, deductions: deductionsC / 100, further: furtherC / 100, net: netC / 100 },
    borne: (netC - decemberC) / 100,
    december: decemberC / 100,
    settlement: settlementC / 100,
    furtherSettlement: furtherSettlement / 100,
    hasConguaglio: withC.some((p) => p.fiscal.C) || furtherSettlement !== 0,
    laterPeriods: later.map((p) => p.period),
    breakdown,
    net: estimate ? compareDecemberNet(estimate, december.find((p) => (p.sequence ?? 1) === 1) ?? december[0]) : null,
  };
}

const ITEM_LABEL: Record<Exclude<NetItemId, `line:${string}`>, string> = {
  salary: 'stipendio',
  thirteenth: 'tredicesima',
  inps: 'INPS',
  funds: 'cassa e altre trattenute',
  irpef: 'IRPEF e conguaglio',
  surtaxes: 'addizionali',
  incapacity: 'incapienza',
};

/** «Cong Sell To Cover Lecoip (9R62)»: a named line as the payslip prints it. */
const lineLabel = (l: PayslipLine) => `${l.description.trim() || l.code} (${l.code})`;

/**
 * R11: December's net, estimated against real, item by item (cents under the hood). Every deduction line of December is named
 * (the estimate holds only the last month's funds: a line it did not hold shows its whole amount). The thirteenth's lines make
 * the thirteenth, the rest of the gross is the salary.
 */
export function compareDecemberNet(estimate: SettlementEstimate, december: Payslip): DecemberNetComparison | null {
  const parts = estimate.decemberParts;
  if (!parts) return null;
  const e = explodePayslip(december);
  const thirteenthR = sumLines([december], (l) => l.column === 'earning' && l.category === 'thirteenth');
  const thirteenthE = toCents(estimate.thirteenthGross);
  const named = linesOf(december, (l) => l.column === 'deduction' && l.category !== 'equityPlanTax');
  const namedTotal = sumC(named.map((l) => toCents(lineAmount(l))));
  // An expected line (R8) with the code of a printed one is compared with it; the others stand by their own name.
  const expected = [...(parts.expectedLines ?? [])];
  const takeExpected = (code: string) => {
    const i = expected.findIndex((x) => x.code !== undefined && x.code.trim().toLowerCase() === code.trim().toLowerCase());
    return i < 0 ? 0 : expected.splice(i, 1)[0].net;
  };
  const items: NetItem[] = [
    { id: 'salary', label: ITEM_LABEL.salary, gap: e.gross - thirteenthR - (parts.gross - thirteenthE) },
    { id: 'thirteenth', label: ITEM_LABEL.thirteenth, gap: thirteenthR - thirteenthE },
    { id: 'inps', label: ITEM_LABEL.inps, gap: -(e.inps - parts.inps) },
    { id: 'funds', label: ITEM_LABEL.funds, gap: -(e.fundsAndOther - namedTotal - parts.funds) },
    { id: 'irpef', label: ITEM_LABEL.irpef, gap: -(e.netTax + e.oneOff - parts.irpef) },
    { id: 'surtaxes', label: ITEM_LABEL.surtaxes, gap: -(e.surtaxes - parts.surtaxes) },
    ...named.map((l) => ({ id: `line:${l.code}` as const, label: lineLabel(l), gap: -toCents(lineAmount(l)) - takeExpected(l.code) })),
    ...expected.map((x, i) => ({ id: `line:expected-${i}` as const, label: x.label, gap: -x.net })),
  ];
  const incapacity = toCents(december.totals.netIncapacity ?? 0);
  if (incapacity !== 0) items.push({ id: 'incapacity', label: ITEM_LABEL.incapacity, gap: incapacity });
  const estimatedC = parts.gross - parts.inps - parts.funds - parts.irpef - parts.surtaxes + parts.expected;
  const realC = toCents(december.totals.netPay);
  return {
    estimated: estimatedC / 100,
    real: realC / 100,
    gap: (realC - estimatedC) / 100,
    items: items.filter((i) => i.gap !== 0).map((i) => ({ ...i, gap: i.gap / 100 })),
  };
}
