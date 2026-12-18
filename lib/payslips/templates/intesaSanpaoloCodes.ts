/** Initial code map of the Intesa Sanpaolo payslip (doc/buste-paga/README.md § 8.2). The user's mapping wins over it. */
import type { CodeMapping } from '../categories';

export const INTESA_CODES: Record<string, CodeMapping> = {
  '0RLM': { category: 'baseSalary' }, // Retribuzione Effettiva
  '/4W7': { category: 'furtherDeduction' }, // Ult.detraz
  '2500': { category: 'mealVouchers' }, // Tickets Consegnati (quantity only)
  '2501': { category: 'mealVouchers' },
  '4PA0': { category: 'taxableBenefit' }, // Premio pol.inf.extra prof
  '4CLT': { category: 'healthFund' }, // Long Term Care
  '4CD6': { category: 'pensionFund' }, // Fondo Protez. c/dipend.: an employee contribution, deducted from the taxable (the real April payslip)
  '4110': { category: 'overtimeBank' }, // Straord Vers In Banca Ore
  '91D4': { category: 'informative' }, // Progr. Ctr. FPC esenti
  '91D6': { category: 'informative' }, // Progr.Ctr.Cas.San.esenti
  '9PA2': { category: 'informative' }, // % FPC Az su Imp TFR
  '9260': { category: 'equityPlanTax' }, // Tratt. Imposte Lecoip MP
  '923D': { category: 'equityPlanTaxable' }, // Assog. Lecoip MP
  '9252': { category: 'equityPlanExempt' }, // Quota Free Share Esente
  '5WTD': { category: 'thirteenth' }, // 13ª mensilità: the quantity is the months, in twelfths
  '/4Y8': { category: 'furtherDeduction' }, // Cong.ult.detrazione: paid among the earnings like /4W7
  '1137': { category: 'otherDeduction' }, // Prosolidar: the CCNL's solidarity contribution
  '9R62': { category: 'equityPlanRecalc' }, // Cong Sell To Cover Lecoip: the December recalculation, it reduces the taxable
  '6CA6': { category: 'healthFundEmployer', invertSign: true }, // Integr. c/az Fondo San.: figurative, printed negative, the progressive grows
  '9564': { category: 'informative' }, // Rett. incap. mese prec.
};

/**
 * The header's components (`PayslipData.salaryComponents`) that are NOT part of the thirteenth's base (§ 21.5 R3), matched as a
 * prefix of the printed label, case ignored: the tram expenses are a refund, not pay (the December payslip pays the thirteenth on
 * stipendio + ad personam only).
 */
export const INTESA_NOT_IN_THIRTEENTH: readonly string[] = ['CONCORSO SPESE'];
