/** Manual entry of a payslip (D5; doc/buste-paga/README.md § 6.6): the minimum the tax engine needs, lines optional. */
import type { PayslipData, PayslipLine } from '@/types/payslip';
import { toCents } from './italianNumber';
import { manualFormErrors } from './payslipNarrative';

/** `Payslip.parser` of a payslip made here; its `fieldSources` stay empty. */
export const MANUAL_PARSER = 'manual';

export interface ManualPayslipForm {
  period: string; // 'YYYY-MM'
  earnings: number; // totale competenze
  inpsContributions: number; // contributi INPS M
  irpefTaxable: number; // imponibile IRPEF M
  grossTax: number; // IRPEF lorda M
  employmentDeduction: number; // detrazione lavoro dipendente M
  furtherDeduction?: number; // ulteriore detrazione del mese (an earnings line)
  netTax: number; // IRPEF netta M
  surtaxesWithheld: number; // addizionali trattenute M
  netPay: number;
  netIncapacity?: number;
  /** Not asked in v1's form but needed by the engine: the INPS base (default: the earnings) and the deduction days. */
  inpsTaxable?: number;
  days?: number;
  fundsAndHealth?: number;
}

const daysInMonth = (period: string) => {
  const [y, m] = period.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};

const REQUIRED: [keyof ManualPayslipForm, string][] = [
  ['earnings', 'il totale competenze'],
  ['inpsContributions', 'i contributi INPS'],
  ['irpefTaxable', "l'imponibile IRPEF"],
  ['grossTax', "l'IRPEF lorda"],
  ['employmentDeduction', 'la detrazione per lavoro dipendente'],
  ['netTax', "l'IRPEF netta"],
  ['surtaxesWithheld', 'le addizionali trattenute'],
  ['netPay', 'il netto'],
];

/** Italian messages; empty when the form can be turned into a payslip. */
export function validateManualForm(form: Partial<ManualPayslipForm>): string[] {
  const errors: string[] = [];
  if (!form.period || !/^\d{4}-(0[1-9]|1[0-2])$/.test(form.period)) errors.push(manualFormErrors.period);
  for (const [key, label] of REQUIRED) {
    const v = form[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) errors.push(manualFormErrors.required(label));
    else if (v < 0) errors.push(manualFormErrors.negative(label));
  }
  return errors;
}

/**
 * `deductions` = earnings − (net − incapacity): derived, not typed, so Q3 cannot be checked on a manual payslip
 * (`runChecks(…, { manual: true })` says «non verificabile»), nor Q1/Q2 (no lines).
 */
export function buildManualPayslip(form: ManualPayslipForm): PayslipData {
  const errors = validateManualForm(form);
  if (errors.length) throw new Error(errors.join(' '));
  const further = form.furtherDeduction ?? 0;
  const incapacity = form.netIncapacity ?? 0;
  const funds = form.fundsAndHealth ?? 0;
  const lines: PayslipLine[] =
    further > 0
      ? [
          {
            code: 'ULTD',
            description: 'Ulteriore detrazione',
            category: 'furtherDeduction',
            oneOff: false,
            amount: further,
            column: 'earning',
          },
        ]
      : [];
  const deductions = (toCents(form.earnings) - (toCents(form.netPay) - toCents(incapacity))) / 100;
  return {
    period: form.period,
    lines,
    linesTotals: { deductions: 0, earnings: further },
    inps: { M: { taxable: form.inpsTaxable ?? form.earnings, contributions: form.inpsContributions } },
    fiscal: {
      M: {
        taxable: form.irpefTaxable,
        grossTax: form.grossTax,
        totalDeductions: form.employmentDeduction,
        netTax: form.netTax,
      },
    },
    surtaxes: {},
    deductions: { M: { days: form.days ?? daysInMonth(form.period), employment: form.employmentDeduction } },
    totals: {
      socialSecurity: form.inpsContributions,
      fundsAndHealth: funds,
      fiscal: (toCents(form.netTax) + toCents(form.surtaxesWithheld)) / 100,
      deductions,
      earnings: form.earnings,
      netPay: form.netPay,
      netIncapacity: incapacity,
    },
  };
}
