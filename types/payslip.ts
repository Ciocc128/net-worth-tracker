/**
 * Payslips («Buste paga»): the data model of doc/buste-paga/README.md § 5.
 * Amounts are euros with two decimals (D-BP10); every comparison and sum runs on whole cents (`toCents`).
 */

export type PayslipColumn = 'figurative' | 'deduction' | 'earning'; // FIGURATIVO, TRATTENUTE, COMPETENZE
export type PayslipRowKind = 'M' | 'A' | 'C';

/** The ids of § 8.1. The list only grows (they are saved): a new id, never a renamed one. */
export type PayslipCategoryId =
  | 'baseSalary'
  | 'thirteenth'
  | 'overtimePaid'
  | 'overtimeBank'
  | 'leave'
  | 'bonus'
  | 'equityPlanTaxable'
  | 'equityPlanExempt'
  | 'equityPlanTax'
  | 'furtherDeduction'
  | 'socialSecurity'
  | 'pensionFund'
  | 'healthFund'
  | 'mealVouchers'
  | 'taxableBenefit'
  | 'reimbursement'
  | 'arrears'
  | 'form730'
  | 'otherDeduction'
  | 'informative'
  | 'unclassified';

/** Where a value came from on the page (RF-03). Absent for manual entries. */
export interface FieldSource {
  page: number; // 1-based
  x: number;
  y: number; // PDF user space, bottom-left origin; x is the right edge for amounts
  width: number;
  height: number;
  section: string; // e.g. 'voci', 'inps', 'fiscale', 'detrazioni', 'totali'
  row?: string; // e.g. 'M', 'A', a voce code
  column?: string; // the header the value was matched to
}

export interface PayslipLine {
  code: string; // '0RLM', '/4W7', …
  description: string;
  referenceMonth?: string; // 'MM/AA' as printed
  flags?: string[]; // 'P', 'F' as printed
  quantity?: number;
  unitAmount?: number;
  amount?: number; // signed as printed; absent for quantity-only lines (tickets)
  column?: PayslipColumn; // absent when amount is absent
  category: PayslipCategoryId; // 'unclassified' until mapped
  oneOff: boolean; // RF-07, default from the category
  source?: FieldSource;
}

export interface MacRow<T> {
  M?: T;
  A?: T;
  C?: T;
}

export interface PayslipData {
  // header (§ 6.5)
  period: string; // 'YYYY-MM'
  issueDate?: string; // ISO date
  valueDate?: string; // ISO date («Data valuta»)
  hireDate?: string;
  contractEndDate?: string;
  qualification?: string; // QUAL CONTR / QUAL ECO as printed
  ccnl?: string;
  contractType?: string;
  partTime?: boolean;
  monthlySalary?: number; // «RETRIBUZIONE MENSILE»
  ibanLast4?: string; // D-BP6: never the whole IBAN
  // sections (§ 6.6)
  lines: PayslipLine[];
  linesTotals: { deductions: number; earnings: number };
  inps: MacRow<{ taxable: number; contributions: number; ivs1pct?: number }>;
  pensionFund?: {
    taxable?: number;
    employer?: number;
    employee?: number;
    extra?: number;
    exemptTotal?: number;
    subjectTotal?: number;
  };
  healthFund?: { taxable?: number; employer?: number; employee?: number; percent?: number };
  fiscal: MacRow<{
    taxable: number;
    deductionsTaxable?: number;
    separateTaxable?: number;
    grossTax: number;
    totalDeductions: number;
    netTax: number;
  }>;
  surtaxes: MacRow<{
    regionalPrev?: number;
    regionalCurr?: number;
    municipalPrev?: number;
    municipalCurr?: number;
    municipalAdvance?: number;
  }>;
  deductions: MacRow<{
    days: number;
    employment: number;
    spouse?: number;
    children?: number;
    charges?: number;
    notEnjoyed?: number;
  }>;
  /** The ten fields of the TFR row. `year` is the «TFR A.C.» column (accrued in the year), which § 5 left out. */
  tfr?: {
    taxable?: number;
    month?: number;
    monthToFund?: number;
    monthToTreasury?: number;
    year?: number;
    yearToFund?: number;
    yearToTreasury?: number;
    rate?: number;
    gross?: number;
    net?: number;
  };
  totals: {
    socialSecurity: number;
    fundsAndHealth: number;
    fiscal: number;
    deductions: number;
    earnings: number;
    netPay: number;
    netIncapacity: number;
  };
}

export type CheckId = 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5' | 'Q6' | 'Q7' | 'Q8' | 'Q9';
export interface CheckResult {
  id: CheckId;
  severity: 'error' | 'warning';
  ok: boolean;
  expected?: number;
  actual?: number;
  message: string; // Italian, from payslipNarrative
}

export interface Payslip extends PayslipData {
  id: string;
  userId: string; // the uploader's uid (D-BP6) — NOT the account ownerId
  accountId: string; // ownerId of the account, for the future integrations
  familyMemberId?: string; // FamilyMember this payslip belongs to (optional in v1)
  employerId: string; // key in payslipSettings.employers
  sequence: number; // 1, or 2+ for a supplementary payslip of the same period (D-BP14)
  parser: string; // 'intesa-sanpaolo@1' | 'manual'
  fileId?: string; // payslipFiles doc id
  fileHash?: string; // sha-256 hex of the PDF bytes
  fieldSources: Record<string, FieldSource>; // key = dotted path, e.g. 'fiscal.M.grossTax'
  manualEdits: Record<string, { extracted: number | string | null; value: number | string | null; at: Date }>;
  checks: CheckResult[];
  createdAt: Date;
  updatedAt: Date;
  // Reserved for the integrations of § 14, never written in v1:
  // linkedExpenseId?: string; linkedPensionContributionIds?: string[];
}

/** `payslipFiles/{id}`: one document per PDF, read only when the PDF is opened (D-BP6). */
export interface PayslipFile {
  id: string;
  userId: string;
  payslipId: string;
  bytes: import('firebase/firestore').Bytes;
  size: number;
  hash: string;
  contentType: 'application/pdf';
  createdAt: Date;
}

/** Numbers of one tax year (§ 9.1). Defined with the engine in BP4; here only so `PayslipSettings` can name it. */
export type TaxYearNumbers = Record<string, unknown>;

/** `payslipSettings/{uid}` (D-BP7): where the feature keeps what Impostazioni does not. */
export interface PayslipSettings {
  userId: string;
  employers: { id: string; name: string; taxCode?: string; templateId?: string }[];
  codeMappings: Record<string /* employerId */, Record<string /* code */, { category: PayslipCategoryId; oneOff?: boolean }>>;
  residenceByYear: Record<string /* 'YYYY' */, ResidenceYear>;
  taxOverrides?: Record<string /* 'YYYY' */, Partial<TaxYearNumbers>>; // D-BP7: only what the user typed
  expectedLines?: Record<string /* employerId */, { code: string; months?: number[] }[]>; // RF-27
}

export interface ResidenceYear {
  region: string;
  municipality: string; // free text, D-BP16
  regionalBrackets: { upTo: number | null; rate: number }[]; // progressive, rate in %
  municipalRate: number; // %
  municipalExemptionThreshold?: number; // € — below it nothing is due
}
