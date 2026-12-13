/**
 * The «anno minimo» of doc/buste-paga/README.md § 20.7: twelve payslips of 2026 entered by hand, one employer, the same row M
 * every month. Invented, round figures (WORKFLOW.md rule 7, D-BP0, D-BP15).
 *
 * Every month: row M taxable 2.500,00 · gross tax 600,00 · deductions 150,00 · net tax 450,00, no further deduction; surtaxes
 * printed regionalPrev 30,00 + municipalPrev 10,00 and, March to November, municipalAdvance 5,00.
 *   Variant D: December has row C net tax −100,00 and row A 30.000,00 / 7.200,00 / 1.900,00 / 5.300,00.
 *   Variant G: December has no row C, row A 30.000,00 / 7.200,00 / 1.800,00 / 5.400,00; plus a January 2027 with the same row M,
 *              row A = row M and row C net tax −100,00.
 */
import type { Payslip, PayslipData } from '@/types/payslip';

type Row = { taxable: number; grossTax: number; totalDeductions: number; netTax: number };

export const CLOSING_YEAR = 2026;
export const CLOSING_EMPLOYER = 'datore-chiusura';

const M: Row = { taxable: 2500, grossTax: 600, totalDeductions: 150, netTax: 450 };

const pad = (m: number) => String(m).padStart(2, '0');

interface SlipOptions {
  period: string;
  A?: Row;
  C?: Partial<Row> & { netTax: number };
  employerId?: string;
  sequence?: number;
  settlementYear?: number;
  id?: string;
  updatedAt?: Date;
}

export function closingSlip(o: SlipOptions): Payslip {
  const month = Number(o.period.slice(5, 7));
  const advance = month >= 3 && month <= 11 ? 5 : 0;
  const surtaxes = 30 + 10 + advance;
  const data: PayslipData = {
    period: o.period,
    monthlySalary: 2500,
    lines: [],
    linesTotals: { deductions: 0, earnings: 2500 },
    inps: { M: { taxable: 2500, contributions: 229.75 } },
    fiscal: {
      M: { ...M },
      ...(o.A ? { A: { ...o.A } } : {}),
      ...(o.C ? { C: { taxable: 0, grossTax: 0, totalDeductions: 0, ...o.C } } : {}),
    },
    surtaxes: { M: { regionalPrev: 30, municipalPrev: 10, ...(advance ? { municipalAdvance: advance } : {}) } },
    deductions: { M: { days: 30, employment: 150 } },
    totals: {
      socialSecurity: 229.75,
      fundsAndHealth: 0,
      fiscal: 450 + (o.C?.netTax ?? 0) + surtaxes,
      deductions: 229.75 + 450 + (o.C?.netTax ?? 0) + surtaxes,
      earnings: 2500,
      netPay: 2500 - 229.75 - 450 - (o.C?.netTax ?? 0) - surtaxes,
      netIncapacity: 0,
    },
  };
  return {
    ...data,
    id: o.id ?? `slip-${o.period}-${o.sequence ?? 1}`,
    userId: 'u',
    accountId: 'u',
    employerId: o.employerId ?? CLOSING_EMPLOYER,
    sequence: o.sequence ?? 1,
    parser: 'manual',
    fieldSources: {},
    manualEdits: {},
    checks: [],
    ...(o.settlementYear !== undefined ? { settlementYear: o.settlementYear } : {}),
    createdAt: new Date('2026-01-01T12:00:00Z'),
    updatedAt: o.updatedAt ?? new Date('2026-01-01T12:00:00Z'),
  };
}

/** January to November 2026, row A as the running sum of row M. */
export function januaryToNovember(): Payslip[] {
  return Array.from({ length: 11 }, (_, i) => {
    const k = i + 1;
    return closingSlip({ period: `${CLOSING_YEAR}-${pad(k)}`, A: { taxable: 2500 * k, grossTax: 600 * k, totalDeductions: 150 * k, netTax: 450 * k } });
  });
}

export const decemberD = () =>
  closingSlip({ period: `${CLOSING_YEAR}-12`, A: { taxable: 30000, grossTax: 7200, totalDeductions: 1900, netTax: 5300 }, C: { netTax: -100 } });

export const decemberG = () => closingSlip({ period: `${CLOSING_YEAR}-12`, A: { taxable: 30000, grossTax: 7200, totalDeductions: 1800, netTax: 5400 } });

/** January 2027 with the settlement of 2026 in row C; `settlementYear` only when the person confirmed it. */
export const januaryG = (settlementYear?: number) =>
  closingSlip({ period: `${CLOSING_YEAR + 1}-01`, A: { ...M }, C: { netTax: -100 }, settlementYear });

export const variantD = (): Payslip[] => [...januaryToNovember(), decemberD()];
export const variantG = (settlementYear?: number): Payslip[] => [...januaryToNovember(), decemberG(), januaryG(settlementYear)];
