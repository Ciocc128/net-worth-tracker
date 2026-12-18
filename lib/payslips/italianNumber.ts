/** Italian number parsing for payslips (doc/buste-paga/README.md § 6.2). */

const WITH_THOUSANDS = /^-?\d{1,3}(\.\d{3})*,\d+$/;
const PLAIN = /^-?\d+,\d+$/;

/** `'2.500,00'` → 2500, `'-100,00'` → -100, `'83,3333'` → 83.3333. A non-matching string is `null`, never `NaN`. */
export function parseItalianAmount(text: string): number | null {
  let s = text.trim();
  // A minus in tail position (`1.000,00-`, the conguaglio rows of December, § 21.5 R1): a negative amount, never both ends.
  let trailing = false;
  if (s.endsWith('-')) {
    if (s.startsWith('-')) return null;
    s = s.slice(0, -1);
    trailing = true;
  }
  if (!WITH_THOUSANDS.test(s) && !PLAIN.test(s)) return null;
  const n = Number(s.replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  return trailing ? -n : n;
}

/** The amount of a line as it counts: the printed one, times −1 when the line's sign is printed the wrong way (D-BP67). */
export function lineAmount(line: { amount?: number; invertSign?: boolean }): number {
  return (line.amount ?? 0) * (line.invertSign ? -1 : 1);
}

/** Whole cents: every comparison and sum on payslip amounts runs on these (D-BP10). */
export function toCents(n: number): number {
  return Math.round(n * 100);
}
