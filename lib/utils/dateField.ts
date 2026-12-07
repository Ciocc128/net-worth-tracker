/**
 * The text of a date field typed on a desktop (doc/calendario-campi-data/README.md § 5).
 *
 * A date field keeps the value contract of `<input type="date">` — an ISO `YYYY-MM-DD` string, `''`
 * for none — and of `<input type="month">` — `YYYY-MM`. What the reader SEES and types on a desktop
 * is Italian: `gg/mm/aaaa` and `mm/aaaa`. These helpers turn one into the other, with no Date
 * arithmetic that could cross a timezone: every function works on the calendar's own digits.
 */

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Whether y-m-d is a real calendar day (no 31 April, no 29 February outside a leap year). */
function isRealDay(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

/** A two-digit year is this century's: «26» → 2026 (D-CD3). */
function expandYear(text: string): number {
  const n = Number(text);
  return text.length === 2 ? 2000 + n : n;
}

/** ISO `YYYY-MM-DD` → `gg/mm/aaaa`; anything that is not a full ISO day → `''`. */
export function isoToItalianDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * What the reader typed → ISO `YYYY-MM-DD`, or `null` when it is not a whole, real day.
 *
 * Accepted (D-CD3): `15/03/2026`, `15/3/2026`, `15-3-26`, `15.03.2026`, `15 03 2026`, the eight
 * digits `15032026`, and the ISO `2026-03-15` itself (a paste from elsewhere, or a test's `fill`).
 * A partial text (`15/03/`) is `null`: the field waits for the rest rather than guessing it.
 */
export function parseItalianDate(text: string): string | null {
  const t = text.trim();
  if (!t) return null;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (iso) {
    const [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    return isRealDay(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
  }

  const it = /^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{4}|\d{2})$/.exec(t);
  const digits = /^(\d{2})(\d{2})(\d{4})$/.exec(t);
  const parts = it ?? digits;
  if (!parts) return null;
  const d = Number(parts[1]);
  const m = Number(parts[2]);
  const y = expandYear(parts[3]);
  return isRealDay(y, m, d) ? `${y}-${pad2(m)}-${pad2(d)}` : null;
}

/** ISO `YYYY-MM` → `mm/aaaa`; anything else → `''`. */
export function isoToItalianMonth(iso: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(iso);
  if (!match) return '';
  return `${match[2]}/${match[1]}`;
}

/** `03/2026`, `3/2026`, `3-26`, `032026`, or the ISO `2026-03` → `2026-03`; else `null`. */
export function parseItalianMonth(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const iso = /^(\d{4})-(\d{1,2})$/.exec(t);
  const it = /^(\d{1,2})[/.\-\s](\d{4}|\d{2})$/.exec(t);
  const digits = /^(\d{2})(\d{4})$/.exec(t);
  let y: number;
  let m: number;
  if (iso) {
    y = Number(iso[1]);
    m = Number(iso[2]);
  } else if (it ?? digits) {
    const parts = (it ?? digits)!;
    m = Number(parts[1]);
    y = expandYear(parts[2]);
  } else {
    return null;
  }
  if (m < 1 || m > 12 || y < 1000 || y > 9999) return null;
  return `${y}-${pad2(m)}`;
}

/**
 * Whether an ISO value (day or month: the two compare as strings of the same shape) sits inside
 * `[min, max]`; a bound left out does not bind. ISO strings of one shape order like their dates.
 */
export function isWithinBounds(iso: string, min?: string, max?: string): boolean {
  if (min && iso < min) return false;
  if (max && iso > max) return false;
  return true;
}

/** A local-midnight Date for the calendar grid (react-day-picker works on local days). */
export function isoToLocalDate(iso: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return undefined;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** The local calendar day of a Date the grid handed back → ISO `YYYY-MM-DD`. */
export function localDateToIso(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}
