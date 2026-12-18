import type { YearSummary } from '@/lib/payslips/summary/yearSummary';
import type { CuFigures } from '@/lib/payslips/summary/cuFigures';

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
  | 'equityPlanRecalc'
  | 'furtherDeduction'
  | 'socialSecurity'
  | 'pensionFund'
  | 'healthFund'
  | 'healthFundEmployer'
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
  /** The printed sign is the wrong way round (6CA6, D-BP67): the amount stays as printed, readers go through `lineAmount`. */
  invertSign?: true;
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
  /** The header's rows above «RETRIBUZIONE MENSILE», as printed (§ 21.5 R3): salary, ad personam, tram allowance. */
  salaryComponents?: { label: string; amount: number }[];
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

export type CheckId = 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5' | 'Q6' | 'Q7' | 'Q8' | 'Q9' | 'Q10' | 'Q11';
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
  /**
   * What reached the person beside the payslip, typed by hand on the payslip of the month (D-BP30, § 16.4 R2): today only the
   * Sell to Cover refund of an equity plan. Never read from the PDF, never touched by «Rielabora». Absent = none.
   */
  offPayslip?: OffPayslipEntry[];
  /**
   * The tax year whose settlement (row C) this payslip carries, when it is not the year of `period` (D-BP48, § 20.4 R1): a
   * January or February payslip of N+1 that brings the settlement of N. Proposed by the review and confirmed by the person;
   * only `year(period) − 1` is read (any other value is ignored). Absent = the year of `period`. Bookkeeping: «Rielabora»
   * never touches it.
   */
  settlementYear?: number;
  createdAt: Date;
  updatedAt: Date;
  /**
   * DB3 (§ 21.6 C-R6): the Cashflow income row this payslip last wrote (`Expense.linkedPayslipId` points back). A pointer to a
   * row that is gone (deleted by the account's co-owner, who cannot touch this private document) reads as no link.
   */
  linkedExpenseId?: string;
  // Reserved for the integrations of § 14, never written yet: linkedPensionContributionIds?: string[];
}

/**
 * DB3 (§ 21.6 C-R1, D-BP70): the employer's salary in Cashflow is the income row of this category (and sub-category, when
 * written) in the payslip's month; a new row lands on `cashAssetId`. Absent = no link, nothing shows anywhere.
 */
export interface PayslipCashflowIncome {
  categoryId: string;
  subCategoryId?: string;
  cashAssetId?: string;
}

export interface PayslipEmployer {
  id: string;
  name: string;
  taxCode?: string;
  templateId?: string;
  monthlyPayments?: number; // D-BP26: 13 by default
  cashflowIncome?: PayslipCashflowIncome;
}

/** One entry of `Payslip.offPayslip`. Amounts in euros, two decimals. */
export interface OffPayslipEntry {
  kind: 'sellToCoverRefund';
  /** The cash the plan paid back after selling shares to cover its taxes. */
  amount: number;
  /** ISO date of the credit, as the person typed it. */
  date?: string;
  /**
   * PA10, D-BP32: true when the shares sold by the Sell to Cover are NOT inside the assigned value (`923D` + `9252`). Then the
   * refund is a source of its own and the shares kept are assigned − taxes. Absent = false: the sold shares are inside.
   */
  soldSharesOutsideAssigned?: boolean;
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

/** A progressive bracket: `upTo` null = no upper bound; `rate` in percent. */
export interface TaxBracket {
  upTo: number | null;
  rate: number;
}

/** Numbers of one tax year (doc/buste-paga/README.md § 9.1). The formulas that read them live in code (`formulaSet`). */
export interface TaxYearNumbers {
  irpefBrackets: TaxBracket[];
  /** TUIR art. 13 c. 1 and c. 1.1. */
  employment: {
    base15k: number;
    floor: number;
    floorFixedTerm: number;
    mid: { base: number; extra: number; top: number; span: number };
    high: { base: number; top: number; span: number };
    bonus: { amount: number; from: number; to: number };
  };
  /** L. 207/2024 art. 1 c. 6. `from` is exclusive: at or below it nothing is due. */
  further: { full: number; from: number; fullUpTo: number; zeroAt: number; prorated: boolean };
  mealVoucherExempt: { electronic: number; paper: number };
  municipalAdvanceRate: number;
  installments: { balanceMax: number; advanceMax: number; advanceFromMonth: number };
  checks: { inpsRateRange: [number, number] };
}

/**
 * A parameter's source (D-BU14): the law's name (what the page shows as the link's text), its Normattiva address and what the
 * article says about this number; or the app's own convention (a quadrature), which is not a norm and never reaches the screen.
 */
export type TaxSource = { law: string; url: string; note: string } | { convention: string };

export type TaxFormulaSet = 'tuir-2025';

export interface TaxYearParams extends TaxYearNumbers {
  year: number;
  /** The formulas of § 9.2; a new law is a new set, never an edited one. */
  formulaSet: TaxFormulaSet;
  verifiedOn: string;
  /** Field path → source (Normattiva URN with `!vig`). Arrays are one path (e.g. `irpefBrackets`). */
  sources: Record<string, TaxSource>;
}

type DeepPartial<T> = T extends readonly unknown[] ? T : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

/** What the user typed for a year (D-BP7): any subset, field by field; an array is replaced whole. */
export type TaxYearOverrides = DeepPartial<TaxYearNumbers>;

/**
 * A line the user expects on the employer's payslips (RF-27, D-BP38): matched by `code` or by a piece of the `description`
 * (a real line without a stable code, e.g. a holiday not paid), in the listed months (1–12) or, with none, in every month.
 */
export interface ExpectedLine {
  code?: string;
  description?: string;
  months?: number[];
  /** § 21.5 R8 (D-BP65): the amount the line carries in each of its months, in euros; counted only with `months` written. */
  amount?: number;
  /** Where the amount goes: a deduction lowers the month's net (the default), an earning raises it. */
  column?: 'deduction' | 'earning';
}

/** `payslipSettings/{uid}` (D-BP7): where the feature keeps what Impostazioni does not. */
export interface PayslipSettings {
  userId: string;
  employers: PayslipEmployer[];
  codeMappings: Record<string /* employerId */, Record<string /* code */, { category: PayslipCategoryId; oneOff?: boolean; invertSign?: true }>>;
  residenceByYear: Record<string /* 'YYYY' */, ResidenceYear>;
  taxOverrides?: Record<string /* 'YYYY' */, TaxYearOverrides>; // D-BP7: only what the user typed
  expectedLines?: Record<string /* employerId */, ExpectedLine[]>; // RF-27, D-BP38
  /** § 20.4 R5 (D-BP47): the closed tax years, by 'YYYY'. Written only by `closeYear`/`reopenYear`, one key at a time. */
  closedYears?: Record<string /* 'YYYY' */, ClosedTaxYear>;
}

/**
 * The snapshot of a closed tax year: `payslipSettings.closedYears['YYYY']` (doc/buste-paga/README.md § 20.4 R5, D-BP44, D-BP52).
 * The model the tab drew is kept as a JSON string (Firestore holds no nested arrays nor `undefined`, and the model's types will
 * change): `schemaVersion` says how to read it. The summary is a Firestore map, so the CU's figures (CH3) can sit beside it.
 */
export interface ClosedTaxYear {
  schemaVersion: 1;
  /** ISO date and time of the closing. */
  closedAt: string;
  /** `PAYSLIP_ENGINE_VERSION` at closing time (D-BP53). */
  engineVersion: string;
  formulaSet: TaxFormulaSet;
  /** `params.verifiedOn` of the year's parameters. */
  paramsVerifiedOn: string;
  /** The year had `taxOverrides` (the person's corrections) when it was closed. */
  userCorrected: boolean;
  /** «Bari · Puglia», «Comune X (scritto a mano)»; absent without a residence. */
  residenceLabel?: string;
  /** `updatedOn` of the surtax dataset the preset was read from; absent for a residence typed by hand. */
  surtaxDataUpdatedOn?: string;
  /** D-BP54: the payslips the snapshot was made of (the year's, plus a later one whose row C is this year's), `updatedAt` in ms. */
  payslips: { id: string; period: string; updatedAt: number }[];
  /** D-BP52: `JSON.stringify` of the 'ok' `FiscalYearModel` the tab drew. */
  model: string;
  summary: YearSummary;
  /** D-BP50, D-BP57: what the person typed from the CU, by point (`CU_FIELDS`); an absent field was not typed. */
  cu?: CuFigures;
  /** ISO date and time of the last «Salva» of the CU's figures. */
  cuTypedAt?: string;
}

/** The rates typed by hand for a municipality outside the dataset («Altro comune»), and the shape saved before BP14. */
export interface ManualResidence {
  region: string;
  municipality: string; // free text
  regionalBrackets: { upTo: number | null; rate: number }[]; // progressive, rate in %
  municipalRate: number; // %
  municipalExemptionThreshold?: number; // € — at or below it nothing is due; above it, due on the whole income
}

/**
 * The residence at 1 January of a year (D-BP36, D-BP37; doc/buste-paga/README.md § 16.4 R7). A dataset municipality is saved
 * as a REFERENCE (its cadastral code, `{ preset: 'L219' }`), so it follows the dataset's updates; another one as the rates the
 * user typed. A document saved before BP14 has the bare `ManualResidence` shape and is read as `{ manual }`
 * (`resolveResidence`): no migration. `firstYearOfWork`: in that year no surtax and no advance is withheld (nothing was due
 * the year before), and the page says so instead of a bare zero.
 */
export type ResidenceYear =
  | { preset: string; firstYearOfWork?: boolean }
  | { manual: ManualResidence; firstYearOfWork?: boolean }
  | (ManualResidence & { firstYearOfWork?: boolean });

/** Status of a dataset row: read on the official source for that year, carried from an earlier year, or not yet read. */
export type SurtaxDataStatus = 'verified' | 'presumed' | 'toVerify';

/** A typed regional rule that replaces or corrects the progressive brackets (§ 16.4 R7). */
export type RegionalSpecialRule =
  /** Income ≤ `upTo`: `rate` % on the whole income instead of the brackets (Lazio: 1,73% up to 28.000 €). */
  | { kind: 'flatBelow'; upTo: number; rate: number }
  /** `from` < income ≤ `to`: `amount` € off the regional surtax of the year (Lazio: 60 € between 28.001 and 30.000 €). */
  | { kind: 'deduction'; from: number; to: number; amount: number };

/** The rates the engine reads, whatever their origin. */
export interface SurtaxRates {
  regionalBrackets: { upTo: number | null; rate: number }[];
  regionalRules?: RegionalSpecialRule[];
  /** A single municipal rate in %, or progressive `municipalBrackets`: one of the two. */
  municipalRate?: number;
  municipalBrackets?: { upTo: number | null; rate: number }[];
  municipalExemptionThreshold?: number;
}
