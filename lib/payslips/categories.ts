/**
 * Normalisation of payslip lines (doc/buste-paga/README.md § 8).
 * The ids are SAVED on every payslip: the list only grows, an id is never renamed.
 */
import type { PayslipCategoryId, PayslipSettings } from '@/types/payslip';

export interface CategoryDef {
  label: string;
  /** Counts toward the taxable base (Q9, D-BP4) when it is an earning or a figurative line. */
  taxable: boolean;
  /** Default of the line's `oneOff` (RF-07). */
  oneOff: boolean;
}

export const PAYSLIP_CATEGORIES: Record<PayslipCategoryId, CategoryDef> = {
  baseSalary: { label: 'Stipendio base', taxable: true, oneOff: false },
  thirteenth: { label: 'Tredicesima', taxable: true, oneOff: false },
  overtimePaid: { label: 'Straordinari pagati', taxable: true, oneOff: false },
  overtimeBank: { label: 'Straordinari in banca ore', taxable: false, oneOff: false },
  leave: { label: 'Ferie, permessi, festività', taxable: true, oneOff: false },
  bonus: { label: 'Premi e una tantum', taxable: true, oneOff: true },
  equityPlanTaxable: { label: 'Piano azionario: imponibile', taxable: true, oneOff: true },
  equityPlanExempt: { label: 'Piano azionario: esente', taxable: false, oneOff: true },
  equityPlanTax: { label: 'Piano azionario: imposte', taxable: false, oneOff: true },
  furtherDeduction: { label: 'Ulteriore detrazione', taxable: false, oneOff: false },
  socialSecurity: { label: 'Contributi INPS', taxable: false, oneOff: false },
  pensionFund: { label: 'Fondo pensione', taxable: false, oneOff: false },
  healthFund: { label: 'Cassa sanitaria', taxable: false, oneOff: false },
  mealVouchers: { label: 'Buoni pasto', taxable: false, oneOff: false },
  taxableBenefit: { label: 'Benefit imponibili', taxable: true, oneOff: false },
  reimbursement: { label: 'Rimborsi', taxable: false, oneOff: false },
  arrears: { label: 'Arretrati', taxable: true, oneOff: true },
  form730: { label: 'Rimborsi o trattenute 730', taxable: false, oneOff: true },
  otherDeduction: { label: 'Altre trattenute', taxable: false, oneOff: false },
  informative: { label: 'Informativo', taxable: false, oneOff: false },
  unclassified: { label: 'Da classificare', taxable: false, oneOff: false },
};

export interface CodeMapping {
  category: PayslipCategoryId;
  oneOff?: boolean;
}

export interface ResolvedCategory {
  category: PayslipCategoryId;
  oneOff: boolean;
  /** Where the answer came from: the user's mapping, the template's, or nowhere. */
  source: 'settings' | 'template' | 'none';
}

/**
 * The user's mapping first (`settings.codeMappings[employerId][code]`), then the template's, then `unclassified`.
 * `oneOff` is the mapping's when it wrote one, otherwise the category's default.
 */
export function resolveCategory(
  employerId: string | undefined,
  code: string,
  settings: Pick<PayslipSettings, 'codeMappings'> | undefined,
  templateMap: Record<string, CodeMapping>,
): ResolvedCategory {
  const own = employerId ? settings?.codeMappings?.[employerId]?.[code] : undefined;
  const hit = own ?? templateMap[code];
  if (!hit) return { category: 'unclassified', oneOff: PAYSLIP_CATEGORIES.unclassified.oneOff, source: 'none' };
  return {
    category: hit.category,
    oneOff: hit.oneOff ?? PAYSLIP_CATEGORIES[hit.category].oneOff,
    source: own ? 'settings' : 'template',
  };
}

/** The lines of a payslip that count toward the ordinary taxable base, without the one-off ones (D-BP4). */
export function isTaxableCategory(id: PayslipCategoryId): boolean {
  return PAYSLIP_CATEGORIES[id].taxable;
}
