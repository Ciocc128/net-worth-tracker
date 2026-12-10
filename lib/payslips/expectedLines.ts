/**
 * Expected lines (doc/buste-paga/README.md § 11.3 RF-27, D-BP38): what the user says a payslip of an employer must
 * carry — by code OR by a piece of the description, every month or only in some. A payslip that lacks one raises the
 * notice «voce attesa assente». Pure: no month without a payslip is reported here (that is the missing-month notice).
 */
import type { ExpectedLine, Payslip } from '@/types/payslip';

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

/** The «Voci attese» form: a code and/or a piece of description, the months as «3, 7» (1–12), empty = every month. */
export function parseExpectedInput(code: string, description: string, months: string): { value?: ExpectedLine; error?: string } {
  const c = code.trim();
  const d = description.trim();
  if (!c && !d) return { error: 'Scrivi il codice o un pezzo della descrizione della voce.' };
  const list = months
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);
  if (list.some((m) => !Number.isInteger(m) || m < 1 || m > 12)) return { error: 'I mesi sono numeri da 1 a 12, separati da virgole.' };
  const value: ExpectedLine = {};
  if (c) value.code = c;
  if (d) value.description = d;
  if (list.length > 0) value.months = [...new Set(list)].sort((a, b) => a - b);
  return { value };
}
