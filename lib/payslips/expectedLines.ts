/**
 * Expected lines (doc/buste-paga/README.md § 11.3 RF-27, D-BP38): what the user says a payslip of an employer must
 * carry — by code OR by a piece of the description, every month or only in some. A payslip that lacks one raises the
 * notice «voce attesa assente». Pure: no month without a payslip is reported here (that is the missing-month notice).
 */
import { EMPTY_DRAFT, isEmptyDraft, readableValue, type NumberDraft } from '@/lib/utils/numberInput';
import type { ExpectedLine, Payslip, PayslipSettings } from '@/types/payslip';
import { isTaxableCategory, PAYSLIP_CATEGORIES, resolveCategory } from './categories';
import { INTESA_CODES } from './templates/intesaSanpaoloCodes';
import type { ExpectedAmount } from './tax/projection';

const norm = (s: string) => s.trim().toLowerCase();

/** The text the user typed for the line, as the notice and the list say it. */
export function expectedLineLabel(e: ExpectedLine): string {
  const code = e.code?.trim();
  const description = e.description?.trim();
  if (code && description) return `${description} (${code})`;
  return description || code || '';
}

/** True when `lines` carries the expected line: the same code, or the description contains the typed words. */
export function hasExpectedLine(lines: Payslip['lines'], e: ExpectedLine): boolean {
  const code = e.code?.trim();
  const description = e.description?.trim();
  if (!code && !description) return true; // an empty entry expects nothing
  return lines.some((l) => (code ? norm(l.code) === norm(code) : false) || (description ? norm(l.description).includes(norm(description)) : false));
}

export interface MissingExpected {
  /** `${employerId}|${year}|${index}` — stable per entry and year. */
  id: string;
  label: string;
  year: number;
  /** Months (1–12) with a payslip that lacks the line, oldest first. */
  months: number[];
}

/**
 * For each employer, year and expected entry, the months that HAVE a payslip but not the line. A month with two payslips
 * (a supplementary one, D-BP14) counts the line if either carries it.
 */
export function findMissingExpected(payslips: readonly Payslip[], expected: Record<string, ExpectedLine[]> | undefined): MissingExpected[] {
  if (!expected) return [];
  const out: MissingExpected[] = [];
  for (const [employerId, entries] of Object.entries(expected)) {
    const mine = payslips.filter((p) => p.employerId === employerId);
    const years = [...new Set(mine.map((p) => Number(p.period.slice(0, 4))))].sort((a, b) => a - b);
    entries.forEach((entry, index) => {
      const label = expectedLineLabel(entry);
      if (!label) return;
      for (const year of years) {
        const byMonth = new Map<number, Payslip[]>();
        for (const p of mine.filter((q) => q.period.startsWith(`${year}-`))) {
          const m = Number(p.period.slice(5, 7));
          (byMonth.get(m) ?? byMonth.set(m, []).get(m)!).push(p);
        }
        const months = [...byMonth.keys()]
          .filter((m) => !entry.months || entry.months.length === 0 || entry.months.includes(m))
          .filter((m) => !byMonth.get(m)!.some((p) => hasExpectedLine(p.lines, entry)))
          .sort((a, b) => a - b);
        if (months.length > 0) out.push({ id: `${employerId}|${year}|${index}`, label, year, months });
      }
    });
  }
  return out;
}

/**
 * The «Voci attese» form: a code and/or a piece of description, the months as «3, 7» (1–12), empty = every month; an optional
 * amount (R8) with its column, which needs the months (an every-month line is already inside the ordinary month).
 */
export function parseExpectedInput(
  code: string,
  description: string,
  months: string,
  amount: NumberDraft = EMPTY_DRAFT,
  column: 'deduction' | 'earning' = 'deduction',
): { value?: ExpectedLine; error?: string } {
  const c = code.trim();
  const d = description.trim();
  if (!c && !d) return { error: 'Scrivi il codice o un pezzo della descrizione della voce.' };
  const list = months
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);
  if (list.some((m) => !Number.isInteger(m) || m < 1 || m > 12)) return { error: 'I mesi sono numeri da 1 a 12, separati da virgole.' };
  let parsed: number | undefined;
  if (!isEmptyDraft(amount)) {
    const n = readableValue(amount);
    if (n === null || n <= 0) return { error: 'L’importo è una cifra in euro maggiore di zero, come 10,00.' };
    if (list.length === 0) return { error: 'Un importo vale nei mesi che scrivi: indica in quali mesi arriva la voce.' };
    parsed = n;
  }
  const value: ExpectedLine = {};
  if (c) value.code = c;
  if (d) value.description = d;
  if (list.length > 0) value.months = [...new Set(list)].sort((a, b) => a - b);
  if (parsed !== undefined) {
    value.amount = parsed;
    value.column = column;
  }
  return { value };
}

/** «10,00 € in trattenuta a dicembre»: the amount of an expected line, in words; null without one. */
export function describeExpectedAmount(e: ExpectedLine): string | null {
  if (e.amount === undefined || !e.months?.length) return null;
  const eur = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }).format(e.amount);
  return `${eur}\u00a0€ ${e.column === 'earning' ? 'in competenza' : 'in trattenuta'}`;
}

/**
 * § 21.5 R8: the expected lines of `employerId` with an amount and months, one entry per month, for the engine. A deduction
 * lowers the month's net; it lowers the taxable when its code's category reduces it (`reducesTaxable`); an earning raises the
 * net, and the taxable when its category is taxable. A line without a code has no category: it moves the net only.
 */
export function expectedAmounts(
  settings: Pick<PayslipSettings, 'expectedLines' | 'codeMappings'> | undefined,
  employerId: string | undefined,
): ExpectedAmount[] {
  if (!employerId) return [];
  const out: ExpectedAmount[] = [];
  for (const e of settings?.expectedLines?.[employerId] ?? []) {
    if (e.amount === undefined || !(e.amount > 0) || !e.months?.length) continue;
    const code = e.code?.trim();
    const category = code ? resolveCategory(employerId, code, settings, INTESA_CODES).category : null;
    const earning = e.column === 'earning';
    const taxable = category === null ? 0 : earning ? (isTaxableCategory(category) ? e.amount : 0) : PAYSLIP_CATEGORIES[category].reducesTaxable ? -e.amount : 0;
    for (const month of e.months) {
      out.push({ month, net: earning ? e.amount : -e.amount, taxable, ...(code ? { code } : {}), label: expectedLineLabel(e) });
    }
  }
  return out;
}
