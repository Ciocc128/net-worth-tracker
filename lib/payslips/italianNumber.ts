/** Italian number parsing for payslips (doc/buste-paga/README.md § 6.2). */

const WITH_THOUSANDS = /^-?\d{1,3}(\.\d{3})*,\d+$/;
const PLAIN = /^-?\d+,\d+$/;

/** `'2.500,00'` → 2500, `'-100,00'` → -100, `'83,3333'` → 83.3333. A non-matching string is `null`, never `NaN`. */
export function parseItalianAmount(text: string): number | null {
  const s = text.trim();
  if (!WITH_THOUSANDS.test(s) && !PLAIN.test(s)) return null;
  const n = Number(s.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Whole cents: every comparison and sum on payslip amounts runs on these (D-BP10). */
export function toCents(n: number): number {
  return Math.round(n * 100);
}
