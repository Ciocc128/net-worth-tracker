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
export const DECEMBER = 12;

/** The header's rows above «RETRIBUZIONE MENSILE»: 2.440,00 + 50,00 + 10,00 = 2.500,00 (Q11). */
export const SALARY_COMPONENTS = [
  { label: 'STIPENDIO', amount: 2440 },
  { label: 'AD PERS. ASSORBIBILE', amount: 50 },
  { label: 'CONCORSO SPESE TRAM', amount: 10 },
];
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

/** The nine months of March–November, as before DB1. */
export function buildScenarios(): PayslipScenario[] {
  return buildYear().nine;
}

/** The December payslip (§ 21.9), on the year state the nine months leave. */
export function buildDecemberScenario(): PayslipScenario {
  return buildYear().december;
}

/** The nine months and December, in period order. */
export function buildAllScenarios(): PayslipScenario[] {
  const { nine, december } = buildYear();
  return [...nine, december];
}

function buildYear(): { nine: PayslipScenario[]; december: PayslipScenario } {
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
      salaryComponents: SALARY_COMPONENTS,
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
  return { nine: out, december: buildDecember({ a, fundCumulative, healthEmployerCumulative, tfrYear }) };
}

interface YearState {
  a: { inpsTaxable: number; inpsContrib: number; taxable: number; gross: number; detr: number; days: number };
  fundCumulative: number;
  healthEmployerCumulative: number;
  tfrYear: number;
}

/**
 * December (§ 21.9): the thirteenth, the conguaglio row C, the minus in tail and the five new codes. Hand-worked, in euros:
 *
 *   thirteenth base = 2.500,00 − tram 10,00 = 2.490,00 → 2.490,00 × 10/12 = 2.075,00 (5WTD, quantity 10)
 *   INPS 9,19% of (2.500,00 + 2.075,00) = 4.575,00 × 0,0919 = 420,4425 → 420,44
 *   health fund, employee: 25,00 + 1,10% of 2.075,00 (22,825 → 22,83) = 47,83
 *   taxable (Q9) = 2.500,00 + 2.075,00 − 420,44 − 47,83 − 100,00 (9R62 reduces it) = 4.006,73
 *   gross tax 23% = 921,5479 → 921,55; employment deduction 31/30 of 100,00 = 103,33; net tax 818,22
 *   row C: gross −200,00, deductions 30,00, net −230,00 (gross − deductions, Q4 on C); IVS 1% returned −25,00
 *   Q10: fiscal total = 818,22 − 230,00 + surtaxes 55,00 = 643,22
 *   earnings 2.500,00 + 40,00 + 200,00 + 2.075,00 = 4.815,00; deduction lines 10,00 + 100,00 = 110,00
 *   deductions 110,00 + 420,44 + 47,83 + 643,22 = 1.221,49; net 4.815,00 − 1.221,49 = 3.593,51
 */
function buildDecember(y: YearState): PayslipScenario {
  const { a } = y;
  const days = DAYS(DECEMBER);
  const salary = 2500;
  const thirteenth = 2075;
  const inpsM = Math.round(((c(salary) + c(thirteenth)) * 919) / 10000);
  const healthEmployee = eur(c(25) + c(22.83));
  const recalc = 100;
  const taxableM = c(salary) + c(thirteenth) - inpsM - c(healthEmployee) - c(recalc);
  const grossM = Math.round((taxableM * 23) / 100);
  const employmentM = Math.round((10000 * days) / 30);
  const netTaxM = grossM - employmentM;
  const C = { taxable: 0, grossTax: -200, totalDeductions: 30, netTax: -230 };
  const surtaxM = c(40) + c(15);
  const fiscalTotal = netTaxM + c(C.netTax) + surtaxM;
  const fundEmployer = 249.5; // 125,00 + 6% of the thirteenth (124,50)
  const fundCumulative = y.fundCumulative + fundEmployer;
  const healthEmployer = 75;
  const healthCumulative = y.healthEmployerCumulative + healthEmployer + 50; // 6CA6 grows the progressive too
  const prevRef = '11/26';
  const lines: PayslipLine[] = [
    line('0RLM', 'Retribuzione Effettiva', 'baseSalary', { flags: ['P', 'F'], quantity: 30, unitAmount: 83.3333, amount: salary, column: 'earning' }),
    line('/4W7', 'Ult.detraz', 'furtherDeduction', { amount: 40, column: 'earning' }),
    line('/4Y8', 'Cong.ult.detrazione', 'furtherDeduction', { amount: 200, column: 'earning' }),
    line('5WTD', '13 Mensilità', 'thirteenth', { quantity: 10, amount: thirteenth, column: 'earning' }),
    line('1137', 'Prosolidar Onlus F.Naz.Cr', 'otherDeduction', { amount: 10, column: 'deduction' }),
    line('9R62', 'Cong Sell To Cover Lecoip', 'equityPlanRecalc', { amount: recalc, column: 'deduction', oneOff: true }),
    line('2500', 'Tickets Consegnati', 'mealVouchers', { referenceMonth: prevRef, quantity: 15, unitAmount: 8 }),
    line('2501', 'Tickets Consegnati', 'mealVouchers', { referenceMonth: prevRef, quantity: 5, unitAmount: 5 }),
    line('91D4', 'Progr. Ctr. FPC esenti', 'informative', { amount: fundCumulative, column: 'figurative' }),
    line('91D6', 'Progr.Ctr.Cas.San.esenti', 'informative', { amount: healthCumulative, column: 'figurative' }),
    { ...line('6CA6', 'Integr. c/az Fondo San.', 'healthFundEmployer', { amount: -50, column: 'figurative' }), invertSign: true },
    line('9PA2', '% FPC Az su Imp TFR', 'informative', { unitAmount: 6 }),
  ];
  const sum = (col: PayslipColumn) => lines.filter((l) => l.column === col && l.amount !== undefined).reduce((s, l) => s + c(l.amount as number), 0);
  const earnings = sum('earning');
  const lineDeductions = sum('deduction');
  const deductions = lineDeductions + inpsM + c(healthEmployee) + fiscalTotal;
  const net = earnings - deductions;
  const ytd = {
    inpsTaxable: a.inpsTaxable + c(salary) + c(thirteenth),
    inpsContrib: a.inpsContrib + inpsM,
    taxable: a.taxable + taxableM,
    gross: a.gross + grossM,
    detr: a.detr + employmentM,
    days: a.days + days,
  };
  const tfrMonth = Math.round((c(salary) * 100) / 1350);
  const tfrYear = y.tfrYear + tfrMonth;
  const expected: PayslipData = {
    period: `${SCENARIO_YEAR}-12`,
    valueDate: `${SCENARIO_YEAR}-12-18`,
    hireDate: SYNTHETIC_HEADER.hireDate,
    qualification: SYNTHETIC_HEADER.qualification,
    ccnl: SYNTHETIC_HEADER.ccnl,
    contractType: SYNTHETIC_HEADER.contractType,
    monthlySalary: salary,
    salaryComponents: SALARY_COMPONENTS,
    ibanLast4: SYNTHETIC_HEADER.ibanLast4,
    lines,
    linesTotals: { deductions: eur(lineDeductions), earnings: eur(earnings) },
    inps: {
      M: { taxable: salary + thirteenth, contributions: eur(inpsM), ivs1pct: 25 },
      A: { taxable: eur(ytd.inpsTaxable), contributions: eur(ytd.inpsContrib) },
      C: { taxable: 0, contributions: 0, ivs1pct: -25 },
    },
    healthFund: { taxable: salary + thirteenth, employer: healthEmployer, employee: healthEmployee },
    pensionFund: { taxable: salary + thirteenth, employer: fundEmployer, exemptTotal: fundCumulative },
    fiscal: {
      M: { taxable: eur(taxableM), grossTax: eur(grossM), totalDeductions: eur(employmentM), netTax: eur(netTaxM) },
      A: { taxable: eur(ytd.taxable), grossTax: eur(ytd.gross), totalDeductions: eur(ytd.detr), netTax: eur(ytd.gross - ytd.detr) },
      C,
    },
    surtaxes: { M: { regionalPrev: 40, municipalPrev: 15 } },
    deductions: {
      M: { days, employment: eur(employmentM) },
      A: { days: ytd.days, employment: eur(ytd.detr) },
      C: { days: 0, employment: 30 },
    },
    tfr: { taxable: salary, month: eur(tfrMonth), monthToTreasury: eur(tfrMonth), year: eur(tfrYear), yearToTreasury: eur(tfrYear) },
    totals: {
      socialSecurity: eur(inpsM),
      fundsAndHealth: healthEmployee,
      fiscal: eur(fiscalTotal),
      deductions: eur(deductions),
      earnings: eur(earnings),
      netPay: eur(net),
      netIncapacity: 0,
    },
  };
  return { period: expected.period, expected: stripUndefined(expected) };
}

function stripUndefined<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
