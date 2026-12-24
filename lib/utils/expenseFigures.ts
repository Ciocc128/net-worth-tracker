/**
 * The euro figures of the expense form (doc/specs/virgola-importi.md § 4.3, D-VI8): which of them the save
 * takes, what they read as, and what stops it. The amount and the instalment plan exclude each other, and the
 * half that is not on screen neither enters the write nor blocks it.
 */
import { installmentsMatch, sumInstallments } from '@/lib/utils/installments';
import { EMPTY_DRAFT, EURO, draftProblem, readableValue, type NumberDraft, type NumberLimits } from '@/lib/utils/numberInput';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';

const AMOUNT_LIMITS: NumberLimits = { required: "L'importo è obbligatorio", positive: "L'importo deve essere positivo" };
const FEE_LIMITS: NumberLimits = { nonnegative: 'La commissione non può essere negativa' };
const INSTALLMENT_LIMITS: NumberLimits = { required: 'Inserisci ogni rata', positive: 'Ogni rata deve essere maggiore di zero' };
export const INSTALLMENT_TOTAL_LIMITS: NumberLimits = {
  required: "L'importo totale è obbligatorio",
  positive: "L'importo totale deve essere positivo",
};

const MAX_INSTALLMENTS = 60;

export interface ExpenseFigureDrafts {
  amount: NumberDraft;
  fee: NumberDraft;
  isInstallment?: boolean;
  installmentMode?: 'auto' | 'manual';
  installmentCount?: number;
  installmentTotalAmount: NumberDraft;
  /** An instalment added by raising their number has no draft until it is written, and can leave a hole. */
  installmentAmounts?: (NumberDraft | undefined)[];
}

export interface ExpenseFigures {
  amount: number | undefined;
  fee: number | undefined;
  installmentTotalAmount: number | undefined;
  installmentAmounts: number[] | undefined;
}

export interface ExpenseFigureProblem {
  path: (string | number)[];
  message: string;
}

/** From 2 to 60, whole; `NaN` is a field left empty. */
export function installmentCountProblem(count: number | undefined): string | null {
  if (count === undefined || Number.isNaN(count)) return 'Inserisci il numero di rate';
  if (!Number.isInteger(count)) return 'Il numero di rate deve essere intero';
  if (count < 2) return 'Almeno 2 rate';
  return count > MAX_INSTALLMENTS ? `Al massimo ${MAX_INSTALLMENTS} rate` : null;
}

/** The instalments on screen, as many as the plan says: a higher number adds empty ones, a lower one leaves the rest behind. */
export function shownInstallments(drafts: readonly (NumberDraft | undefined)[] | undefined, count: number | undefined): NumberDraft[] {
  const length = Math.min(Math.max(Math.floor(count || 0), 0), MAX_INSTALLMENTS);
  return drafts && drafts.length > 0 ? Array.from({ length }, (_, i) => drafts[i] ?? EMPTY_DRAFT) : [];
}

export function readExpenseFigures(data: ExpenseFigureDrafts): { figures: ExpenseFigures; problems: ExpenseFigureProblem[] } {
  const problems: ExpenseFigureProblem[] = [];
  const read = (draft: NumberDraft, limits: NumberLimits, ...path: (string | number)[]): number | undefined => {
    const message = draftProblem(draft, EURO, limits);
    if (message !== null) problems.push({ path, message });
    return message === null ? (readableValue(draft) ?? undefined) : undefined;
  };

  const figures: ExpenseFigures = {
    amount: undefined,
    fee: read(data.fee, FEE_LIMITS, 'fee'),
    installmentTotalAmount: undefined,
    installmentAmounts: undefined,
  };
  if (!data.isInstallment) {
    figures.amount = read(data.amount, AMOUNT_LIMITS, 'amount');
    return { figures, problems };
  }

  const total = read(data.installmentTotalAmount, INSTALLMENT_TOTAL_LIMITS, 'installmentTotalAmount');
  figures.installmentTotalAmount = total;
  const countProblem = installmentCountProblem(data.installmentCount);
  if (countProblem !== null) problems.push({ path: ['installmentCount'], message: countProblem });
  if (data.installmentMode !== 'manual' || countProblem !== null) return { figures, problems };

  const drafts = shownInstallments(data.installmentAmounts, data.installmentCount);
  if (drafts.length === 0) {
    problems.push({ path: ['installmentAmounts'], message: 'Premi «Genera campi rate» e controlla gli importi' });
    return { figures, problems };
  }
  const amounts = drafts.map((draft, i) => read(draft, INSTALLMENT_LIMITS, 'installmentAmounts', i));
  if (!amounts.every((amount) => amount !== undefined)) return { figures, problems };
  figures.installmentAmounts = amounts;
  if (total !== undefined && !installmentsMatch(amounts, total)) {
    problems.push({
      path: ['installmentAmounts'],
      message: `Le rate sommano ${cachedFormatCurrencyEUR(sumInstallments(amounts))}, il totale è ${cachedFormatCurrencyEUR(total)}`,
    });
  }
  return { figures, problems };
}
