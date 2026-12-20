/**
 * The cadence of the rebalance review (RC2, D-RC14; doc/ribilanciamento-2027/revisione-trimestrale.md § 5.9).
 *
 * The rule chooses how often the review runs (`RebalanceRule.reviewEvery`: month · quarter · semester · year,
 * absent = quarter). Periods are CALENDAR periods. A period's review is DUE from its last Italian business day
 * (no Saturday, no Sunday, no national holiday) until a review dated inside that period, or inside the first
 * days of the next one (15 days, 7 for the monthly cadence), is confirmed. No notification: the verdict and
 * the monthly email say it.
 *
 * Every date is an ISO day (`YYYY-MM-DD`) in Italian time: the caller passes `getItalyDateIso()`. Pure,
 * SDK-free (the email Lambda reads it).
 */

import type { ReviewEvery } from '@/lib/utils/allocationUtils';

export interface ReviewPeriod {
  every: ReviewEvery;
  /** First day of the period, ISO. */
  start: string;
  /** Last calendar day of the period, ISO. */
  end: string;
  /** «2027-03» for a month, «2027-Q1», «2027-S1», «2027». */
  key: string;
}

export interface ReviewStatus {
  /** `due` = the period's last business day has come and no review covers it yet. */
  state: 'notDue' | 'due';
  /** The period the status speaks of: the due one, or the next one to review. */
  period: ReviewPeriod;
  /** That period's due date (its last Italian business day), ISO. */
  dueDate: string;
}

/** Months per period, and the grace days after its end during which the past period can still be reviewed. */
const PERIOD_MONTHS: Record<ReviewEvery, number> = { month: 1, quarter: 3, semester: 6, year: 12 };
export const REVIEW_GRACE_DAYS: Record<ReviewEvery, number> = { month: 7, quarter: 15, semester: 15, year: 15 };

// ─── Calendar arithmetic on ISO days (UTC dates: no timezone ever enters) ─────────────────────

function parseIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const date = parseIso(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return toIso(date);
}

function lastDayOfMonth(year: number, month1: number): string {
  return toIso(new Date(Date.UTC(year, month1, 0)));
}

/** Easter Sunday (Gregorian, anonymous algorithm), ISO. */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return toIso(new Date(Date.UTC(year, month - 1, day)));
}

/** The national holidays on which the Italian markets and banks are closed: fixed days and Easter Monday. */
const FIXED_HOLIDAYS = ['01-01', '01-06', '04-25', '05-01', '06-02', '08-15', '11-01', '12-08', '12-25', '12-26'];

export function isItalianHoliday(iso: string): boolean {
  if (FIXED_HOLIDAYS.includes(iso.slice(5))) return true;
  return iso === addDays(easterSunday(Number(iso.slice(0, 4))), 1);
}

export function isItalianBusinessDay(iso: string): boolean {
  const weekday = parseIso(iso).getUTCDay();
  return weekday !== 0 && weekday !== 6 && !isItalianHoliday(iso);
}

// ─── Periods ─────────────────────────────────────────────────────────────────────────────────

/** The calendar period of `every` that contains `dateIso`. */
export function reviewPeriodOf(dateIso: string, every: ReviewEvery): ReviewPeriod {
  const year = Number(dateIso.slice(0, 4));
  const month = Number(dateIso.slice(5, 7));
  const size = PERIOD_MONTHS[every];
  const index = Math.floor((month - 1) / size); // 0-based period of the year
  const firstMonth = index * size + 1;
  const lastMonth = firstMonth + size - 1;
  const start = `${year}-${String(firstMonth).padStart(2, '0')}-01`;
  const end = lastDayOfMonth(year, lastMonth);
  const key =
    every === 'month' ? `${year}-${String(month).padStart(2, '0')}` : every === 'quarter' ? `${year}-Q${index + 1}` : every === 'semester' ? `${year}-S${index + 1}` : `${year}`;
  return { every, start, end, key };
}

function nextPeriod(period: ReviewPeriod): ReviewPeriod {
  return reviewPeriodOf(addDays(period.end, 1), period.every);
}

function previousPeriod(period: ReviewPeriod): ReviewPeriod {
  return reviewPeriodOf(addDays(period.start, -1), period.every);
}

/** The period's due date: its last Italian business day. */
export function reviewDueDate(period: ReviewPeriod): string {
  let day = period.end;
  while (!isItalianBusinessDay(day)) day = addDays(day, -1);
  return day;
}

/**
 * The period a review confirmed on `confirmedIso` stands for: the PREVIOUS period when it falls in that
 * period's grace days (a late review), else its own. A review counts for one period only, so a review on
 * 5 April closes the first quarter and leaves the second one to do.
 */
export function reviewedPeriodOf(confirmedIso: string, every: ReviewEvery): ReviewPeriod {
  const own = reviewPeriodOf(confirmedIso, every);
  const previous = previousPeriod(own);
  return confirmedIso <= addDays(previous.end, REVIEW_GRACE_DAYS[every]) ? previous : own;
}

/**
 * Where the review stands on `todayIso` (§ 5.9, criterion 12): due when today is on or after the current
 * period's due date, or inside the grace days of the previous period, and no confirmed review covers that
 * period; otherwise not due, and the period named is the next one to review.
 *
 * `lastConfirmedIso` is the date of the latest confirmed review (`null` = none ever).
 */
export function reviewStatus(todayIso: string, every: ReviewEvery, lastConfirmedIso: string | null): ReviewStatus {
  // The latest review closes its period and every period before it.
  const reviewed = lastConfirmedIso !== null ? reviewedPeriodOf(lastConfirmedIso, every) : null;
  const covered = (period: ReviewPeriod) => reviewed !== null && reviewed.start >= period.start;
  const current = reviewPeriodOf(todayIso, every);

  // Inside the grace days of the previous period, its review is still the one to do.
  const previous = previousPeriod(current);
  if (todayIso <= addDays(previous.end, REVIEW_GRACE_DAYS[every]) && !covered(previous)) {
    return { state: 'due', period: previous, dueDate: reviewDueDate(previous) };
  }

  const dueDate = reviewDueDate(current);
  if (todayIso >= dueDate) {
    if (!covered(current)) return { state: 'due', period: current, dueDate };
    const next = nextPeriod(current);
    return { state: 'notDue', period: next, dueDate: reviewDueDate(next) };
  }
  return { state: 'notDue', period: current, dueDate };
}

const MONTH_NAMES = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

/** The month a period ends in, lowercase: «marzo» for the first quarter, «dicembre» for the year. */
export function reviewMonthName(period: Pick<ReviewPeriod, 'end'>): string {
  return MONTH_NAMES[Number(period.end.slice(5, 7)) - 1];
}
