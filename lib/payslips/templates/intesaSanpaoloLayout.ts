/**
 * Geometry of the Intesa Sanpaolo payslip (doc/buste-paga/README.md § 6.5), taken from the skeleton
 * `__tests__/fixtures/payslips/intesa-layout.json` (BP1): where each amount's RIGHT edge and baseline sit.
 * `derived` = no real payslip has had a value there yet, the right edge is the header's (D-BP3).
 * `payslipIntesaLayout.test.ts` keeps this file equal to the skeleton.
 */

export interface LayoutField {
  right: number;
  y: number;
  derived: boolean;
}

export const INTESA_FIELDS: Record<string, LayoutField> = {
  'inps.M.taxable': { right: 90.6, y: 274.7, derived: false },
  'inps.M.contributions': { right: 148.2, y: 274.7, derived: false },
  'inps.M.ivs1pct': { right: 205.9, y: 274.7, derived: false },
  'fiscal.M.taxable': { right: 90.6, y: 149.9, derived: false },
  'fiscal.M.deductionsTaxable': { right: 133.8, y: 149.9, derived: true },
  'fiscal.M.separateTaxable': { right: 292.3, y: 149.9, derived: true },
  'fiscal.M.grossTax': { right: 321.1, y: 149.9, derived: false },
  'fiscal.M.totalDeductions': { right: 378.7, y: 149.9, derived: false },
  'fiscal.M.netTax': { right: 436.3, y: 149.9, derived: false },
  'deductions.M.days': { right: 90.6, y: 87.5, derived: false },
  'deductions.M.employment': { right: 148.2, y: 87.5, derived: false },
  'deductions.M.spouse': { right: 191.5, y: 87.5, derived: true },
  'deductions.M.children': { right: 263.5, y: 87.5, derived: true },
  'deductions.M.charges': { right: 383.5, y: 87.5, derived: true },
  'deductions.M.notEnjoyed': { right: 436.3, y: 87.5, derived: true },
  'inps.A.taxable': { right: 90.6, y: 266.9, derived: false },
  'inps.A.contributions': { right: 148.2, y: 266.9, derived: false },
  'inps.A.ivs1pct': { right: 205.9, y: 266.9, derived: true },
  'fiscal.A.taxable': { right: 90.6, y: 142.1, derived: false },
  'fiscal.A.deductionsTaxable': { right: 133.8, y: 142.1, derived: true },
  'fiscal.A.separateTaxable': { right: 292.3, y: 142.1, derived: true },
  'fiscal.A.grossTax': { right: 321.1, y: 142.1, derived: false },
  'fiscal.A.totalDeductions': { right: 378.7, y: 142.1, derived: false },
  'fiscal.A.netTax': { right: 436.3, y: 142.1, derived: false },
  'deductions.A.days': { right: 90.6, y: 79.7, derived: false },
  'deductions.A.employment': { right: 148.2, y: 79.7, derived: false },
  'deductions.A.spouse': { right: 191.5, y: 79.7, derived: true },
  'deductions.A.children': { right: 263.5, y: 79.7, derived: true },
  'deductions.A.charges': { right: 383.5, y: 79.7, derived: true },
  'deductions.A.notEnjoyed': { right: 436.3, y: 79.7, derived: true },
  'inps.C.taxable': { right: 90.6, y: 259.1, derived: true },
  'inps.C.contributions': { right: 148.2, y: 259.1, derived: true },
  'inps.C.ivs1pct': { right: 205.9, y: 259.1, derived: false },
  'fiscal.C.taxable': { right: 90.6, y: 134.3, derived: false },
  'fiscal.C.deductionsTaxable': { right: 133.8, y: 134.3, derived: true },
  'fiscal.C.separateTaxable': { right: 292.3, y: 134.3, derived: true },
  'fiscal.C.grossTax': { right: 321.1, y: 134.3, derived: false },
  'fiscal.C.totalDeductions': { right: 378.7, y: 134.3, derived: false },
  'fiscal.C.netTax': { right: 436.3, y: 134.3, derived: false },
  'deductions.C.days': { right: 90.6, y: 71.9, derived: true },
  'deductions.C.employment': { right: 148.2, y: 71.9, derived: false },
  'deductions.C.spouse': { right: 191.5, y: 71.9, derived: true },
  'deductions.C.children': { right: 263.5, y: 71.9, derived: true },
  'deductions.C.charges': { right: 383.5, y: 71.9, derived: true },
  'deductions.C.notEnjoyed': { right: 436.3, y: 71.9, derived: true },
  'surtaxes.M.regionalPrev': { right: 85.9, y: 110.9, derived: true },
  'surtaxes.M.regionalCurr': { right: 143.4, y: 110.9, derived: true },
  'surtaxes.M.municipalPrev': { right: 201.1, y: 110.9, derived: true },
  'surtaxes.M.municipalCurr': { right: 258.7, y: 110.9, derived: true },
  'surtaxes.M.municipalAdvance': { right: 321.1, y: 110.9, derived: true },
  'pensionFund.taxable': { right: 90.6, y: 220.1, derived: false },
  'pensionFund.employer': { right: 143.4, y: 220.1, derived: false },
  'pensionFund.employee': { right: 205.9, y: 220.1, derived: true },
  'pensionFund.extra': { right: 316.3, y: 220.1, derived: true },
  'pensionFund.exemptTotal': { right: 378.7, y: 204.5, derived: false },
  'pensionFund.subjectTotal': { right: 441.1, y: 204.5, derived: true },
  'healthFund.taxable': { right: 90.6, y: 181.1, derived: false },
  'healthFund.employer': { right: 143.4, y: 181.1, derived: false },
  'healthFund.employee': { right: 201.1, y: 181.1, derived: false },
  'healthFund.percent': { right: 201.1, y: 173.3, derived: false },
  'tfr.taxable': { right: 71.5, y: 48.5, derived: false },
  'tfr.month': { right: 124.2, y: 48.5, derived: false },
  'tfr.monthToFund': { right: 181.9, y: 48.5, derived: false },
  'tfr.monthToTreasury': { right: 244.3, y: 48.5, derived: true },
  'tfr.year': { right: 297.1, y: 48.5, derived: false },
  'tfr.yearToFund': { right: 354.7, y: 48.5, derived: false },
  'tfr.yearToTreasury': { right: 402.7, y: 48.5, derived: true },
  'tfr.rate': { right: 445.9, y: 48.5, derived: false },
  'tfr.gross': { right: 513.1, y: 48.5, derived: false },
  'tfr.net': { right: 580.2, y: 48.5, derived: false },
  'totals.socialSecurity': { right: 513.1, y: 282.5, derived: false },
  'totals.fundsAndHealth': { right: 513.1, y: 251.3, derived: false },
  'totals.fiscal': { right: 513.1, y: 220.1, derived: false },
  'totals.deductions': { right: 513.1, y: 188.9, derived: false },
  'totals.earnings': { right: 580.2, y: 188.9, derived: false },
  'totals.netIncapacity': { right: 580.3, y: 157.7, derived: false },
  'totals.netPay': { right: 546.7, y: 118.7, derived: false },
  'linesTotals.deductions': { right: 513.1, y: 313.7, derived: true },
  'linesTotals.earnings': { right: 580.3, y: 313.7, derived: true },
};

export const INTESA_VOCI = {
  headerY: 633.5,
  firstRowY: 617.9,
  rowPitch: 7.8,
  totalsY: 313.7,
  codeX: 9.1,
  descriptionX: 37.9,
  columns: {
    quantity: 321.1,
    unitAmount: 378.7,
    figurative: 441.1,
    deduction: 513.1,
    earning: 580.2,
  },
  headerRights: {
    quantity: 316.3,
    unitAmount: 378.7,
    figurative: 441.1,
    deduction: 508.3,
    earning: 575.5,
  },
  referenceMonthX: 239.5,
  flagXs: [268.3, 277.9],
} as const;

export const INTESA_HEADER_BOXES = [
  { id: 'period', x: 551.4, y: 781.7, label: 'PERIODO' },
  { id: 'hireDate', x: 172.3, y: 781.7, label: 'DATA' },
  { id: 'groupDate', x: 234.7, y: 781.7, label: 'DATA ASS.GR.' },
  { id: 'qualificationContract', x: 431.5, y: 781.7, label: 'QUAL' },
  { id: 'qualificationEconomic', x: 493.9, y: 781.7, label: 'QUAL ECO' },
  { id: 'contractType', x: 479.5, y: 649.1, label: 'TIPO CONTRATTO' },
  { id: 'ccnl', x: 297.1, y: 695.9, label: 'C.C.N.L.' },
  { id: 'iban', x: 455.4, y: 94.9, label: 'IBAN' },
  { id: 'valueDate', x: 489.1, y: 71.9, label: 'Data valuta' },
] as const;

/** Right edge of the amounts of the header's component rows (STIPENDIO, AD PERS., CONCORSO SPESE), above «RETRIBUZIONE MENSILE». */
export const INTESA_SALARY_COMPONENT_RIGHT = 263.5;

export const INTESA_SALARY_BOX = { id: 'monthlySalary', y: 649.1, right: 277.9 } as const;
