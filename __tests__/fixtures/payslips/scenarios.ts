/**
 * Nine synthetic payslips (March–November of an invented year) for the Intesa Sanpaolo layout
 * (doc/buste-paga/README.md § 13 BP1, D-BP0). Every figure is invented and round (WORKFLOW.md rule 7);
 * the header carries invented identity data. Consistent with Q1–Q9 by construction:
 *
 *   Q1  earnings lines = linesTotals.earnings = totals.earnings
 *   Q2  deduction lines + social security + funds/health + fiscal = totals.deductions
 *   Q3  earnings − deductions = netPay − netIncapacity
 *   Q4  gross tax − deductions = net tax (monthly row and year-to-date row)
 *   Q6  year-to-date = previous + month (+ the equity plan's tax on the gross tax, + its taxable on the taxable)
 *   Q9  month taxable = salary − INPS − the employee's health fund − an employee fund contribution withheld on a line (4CD6)
 *       (the plan's taxable stays out of the month's row)
 *
 * Hand-worked reference for March (see scenarios.test.ts): INPS 9,19% of 2.500,00 = 229,75; taxable 2.500,00 − 229,75
 * = 2.270,25 (no health fund in the first month); gross 23% = 522,16 (522,1575 rounded); employment deduction 31/30 of
 * 100,00 = 103,33; net tax 418,83.
 */
import type { PayslipCategoryId, PayslipColumn, PayslipData, PayslipLine } from '@/types/payslip';

export const SCENARIO_YEAR = 2026;
export const SCENARIO_MONTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

/** Invented identity of the header block; the privacy test forbids anything else of the sort. */
export const SYNTHETIC_HEADER = {
  taxCode: 'RSSMRA80A01H501U',
  surname: 'ROSSI',
  name: 'MARIO',
  iban: 'IT00X0000000000000000000000',
  ibanLast4: '0000',
  qualification: '3A 2L',
  ccnl: 'CREDITO X000',
  contractType: 'Contr. Tempo Ind.',
  hireDate: '2026-03-01',
};

export interface PayslipScenario {
  period: string; // 'YYYY-MM'
  /** What the parser must return, field by field. */
  expected: PayslipData;
}

const DAYS = (m: number) => new Date(SCENARIO_YEAR, m, 0).getDate();
const eur = (cents: number) => cents / 100;
const c = (euros: number) => Math.round(euros * 100);

interface MonthPlan {
  month: number;
  healthEmployee: number; // euros
  healthEmployer: number;
  fundEmployer: number; // 0 before the fund starts
  extraLines: PayslipLine[];
  equityTax?: number; // euros: the plan's withheld tax (9260) in the deduction column
  equityTaxable?: number;
  equityExempt?: number;
}

function line(
  code: string,
  description: string,
  category: PayslipCategoryId,
  o: Partial<PayslipLine> & { oneOff?: boolean } = {},
): PayslipLine {
  return { code, description, category, oneOff: o.oneOff ?? false, ...o };
}

function plans(): MonthPlan[] {
  return SCENARIO_MONTHS.map((month) => {
    const p: MonthPlan = {
      month,
      healthEmployee: month === 3 ? 0 : month === 4 ? 50 : 25,
      healthEmployer: month === 3 ? 0 : month === 4 ? 150 : 75,
      fundEmployer: month === 3 ? 0 : 125,
      extraLines: [],
    };
    if (month === 3) p.extraLines.push(line('4CLT', 'Long Term Care', 'healthFund', { amount: -100, column: 'figurative' }));
    if (month === 4) p.extraLines.push(line('4CD6', 'Fondo Protez.', 'pensionFund', { amount: 10, column: 'deduction' }));
    if (month === 7) {
      p.equityTax = 2500;
      p.equityTaxable = 5000;
      p.equityExempt = 500;
    }
    if (month === 8) p.extraLines.push(line('9564', 'Rett. incap. mese prec.', 'informative', { column: 'figurative' })); // amount: the previous month's netIncapacity, set in buildScenarios
    if (month === 10) {
      p.extraLines.push(
        line('4110', 'Straord Vers In Banca Ore', 'overtimeBank', { quantity: 2, unitAmount: 17.143, amount: 34.29, column: 'figurative' }),
      );
    }
    return p;
  });
}

export function buildScenarios(): PayslipScenario[] {
  const out: PayslipScenario[] = [];
  let a = { inpsTaxable: 0, inpsContrib: 0, taxable: 0, gross: 0, detr: 0, days: 0 };
  let fundCumulative = 0;
  let healthEmployerCumulative = 0;
  let tfrYear = 0;
  let lastIncapacity = 0;
  const salary = 2500;

  for (const p of plans()) {
    const month = p.month;
    const days = DAYS(month);
    const prev = p.month > 3 ? String(month - 1).padStart(2, '0') : '';
    const prevRef = prev ? `${prev}/${String(SCENARIO_YEAR).slice(2)}` : '02/26';

    // --- month figures, in cents ---
    const inpsM = Math.round((c(salary) * 919) / 10000); // 9,19%
    // an employee contribution to a fund withheld in the deduction column (4CD6) comes off the taxable too
    const fundDeduction = p.extraLines.filter((l) => l.column === 'deduction' && l.category === 'pensionFund').reduce((n, l) => n + c(l.amount ?? 0), 0);
    const taxableM = c(salary) - inpsM - c(p.healthEmployee) - fundDeduction;
    const grossM = Math.round((taxableM * 23) / 100);
    const employmentM = Math.round((10000 * days) / 30);
    const netTaxM = grossM - employmentM;
    const surtaxM = c(40) + c(15);
    const fiscalTotal = netTaxM + surtaxM;
    const fundsAndHealth = c(p.healthEmployee);

    // --- lines ---
    const lines: PayslipLine[] = [
      line('0RLM', 'Retribuzione Effettiva', 'baseSalary', { flags: ['P', 'F'], quantity: 30, unitAmount: 83.3333, amount: salary, column: 'earning' }),
      line('/4W7', 'Ult.detraz', 'furtherDeduction', { amount: 40, column: 'earning' }),
    ];
    if (p.equityTax) lines.push(line('9260', 'Tratt. Imposte Lecoip MP', 'equityPlanTax', { amount: p.equityTax, column: 'deduction', oneOff: true }));
    lines.push(
      line('2500', 'Tickets Consegnati', 'mealVouchers', { referenceMonth: prevRef, quantity: 15, unitAmount: 8 }),
      line('2501', 'Tickets Consegnati', 'mealVouchers', { referenceMonth: prevRef, quantity: 5, unitAmount: 5 }),
    );
    if (p.equityTaxable) lines.push(line('923D', 'Assog. Lecoip MP', 'equityPlanTaxable', { amount: p.equityTaxable, column: 'figurative', oneOff: true }));
    for (const l of p.extraLines) if (l.code !== '9564' && l.code !== '4110') lines.push(l);
    for (const l of p.extraLines) {
      if (l.code === '9564') l.amount = eur(lastIncapacity);
      if (l.code === '4110' || l.code === '9564') lines.push(l);
    }
    if (p.fundEmployer) {
      fundCumulative += p.fundEmployer;
      lines.push(line('91D4', 'Progr. Ctr. FPC esenti', 'informative', { amount: fundCumulative, column: 'figurative' }));
    }
    if (p.healthEmployer) {
      healthEmployerCumulative += p.healthEmployer;
      lines.push(line('91D6', 'Progr.Ctr.Cas.San.esenti', 'informative', { amount: healthEmployerCumulative, column: 'figurative' }));
    }
    if (p.equityExempt) lines.push(line('9252', 'Quota Free Share Esente', 'equityPlanExempt', { amount: p.equityExempt, column: 'figurative', oneOff: true }));
    lines.push(line('9PA2', '% FPC Az su Imp TFR', 'informative', { unitAmount: 6 }));

    const sum = (col: PayslipColumn) =>
      lines.filter((l) => l.column === col && l.amount !== undefined).reduce((s, l) => s + c(l.amount as number), 0);
    const earnings = sum('earning');
    const lineDeductions = sum('deduction');
    const deductions = lineDeductions + inpsM + fundsAndHealth + fiscalTotal;
    const net = earnings - deductions;
    lastIncapacity = net < 0 ? -net : 0;

    // --- year to date ---
    a = {
      inpsTaxable: a.inpsTaxable + c(salary),
      inpsContrib: a.inpsContrib + inpsM,
      taxable: a.taxable + taxableM + c(p.equityTaxable ?? 0),
      gross: a.gross + grossM + c(p.equityTax ?? 0),
      detr: a.detr + employmentM,
      days: a.days + days,
    };

    const tfrMonth = Math.round((c(salary) * 100) / 1350); // 1/13,5 of the salary
    tfrYear += tfrMonth;
    const mm = String(month).padStart(2, '0');

    const expected: PayslipData = {
      period: `${SCENARIO_YEAR}-${mm}`,
      valueDate: `${SCENARIO_YEAR}-${mm}-27`,
      hireDate: SYNTHETIC_HEADER.hireDate,
      qualification: SYNTHETIC_HEADER.qualification,
      ccnl: SYNTHETIC_HEADER.ccnl,
      contractType: SYNTHETIC_HEADER.contractType,
      monthlySalary: salary,
      ibanLast4: SYNTHETIC_HEADER.ibanLast4,
      lines,
      linesTotals: { deductions: eur(lineDeductions), earnings: eur(earnings) },
      inps: {
        M: { taxable: salary, contributions: eur(inpsM), ivs1pct: 25 },
        A: { taxable: eur(a.inpsTaxable), contributions: eur(a.inpsContrib) },
      },
      healthFund: p.healthEmployee
        ? { taxable: salary, employer: p.healthEmployer, employee: p.healthEmployee }
        : undefined,
      pensionFund: p.fundEmployer ? { taxable: salary, employer: p.fundEmployer, exemptTotal: fundCumulative } : undefined,
      fiscal: {
        M: { taxable: eur(taxableM), grossTax: eur(grossM), totalDeductions: eur(employmentM), netTax: eur(netTaxM) },
        A: { taxable: eur(a.taxable), grossTax: eur(a.gross), totalDeductions: eur(a.detr), netTax: eur(a.gross - a.detr) },
      },
      surtaxes: { M: { regionalPrev: 40, municipalPrev: 15 } },
      deductions: {
        M: { days, employment: eur(employmentM) },
        A: { days: a.days, employment: eur(a.detr) },
      },
      tfr: {
        taxable: salary,
        month: eur(tfrMonth),
        monthToTreasury: eur(tfrMonth),
        year: eur(tfrYear),
        yearToTreasury: eur(tfrYear),
        ...(month === 3 ? { gross: eur(tfrMonth), net: 170 } : {}),
      },
      totals: {
        socialSecurity: eur(inpsM),
        fundsAndHealth: eur(fundsAndHealth),
        fiscal: eur(fiscalTotal),
        deductions: eur(deductions),
        earnings: eur(earnings),
        netPay: net > 0 ? eur(net) : 0,
        netIncapacity: net < 0 ? eur(-net) : 0,
      },
    };
    out.push({ period: expected.period, expected: stripUndefined(expected) });
  }
  return out;
}

function stripUndefined<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
