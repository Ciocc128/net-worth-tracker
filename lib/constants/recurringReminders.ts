/**
 * Recurring-expense reminders (doc/promemoria-ricorrenze/README.md).
 */

/**
 * The first Italian day (YYYY-MM-DD) a row can ask «è arrivato l'addebito?» (D-PR10): a row dated
 * before it never asks, so the first opening does not hand the user months of old Netflix.
 *
 * Set by PR3, the one that shows the tile (2026-12-16, the day of the PR): if it merges on a later day,
 * the owner moves it to that day in the same merge.
 */
export const DEBIT_CHECK_FROM = '2026-12-16';

/** Days before a series' last row a yearly series (or a one-row series) starts asking «la rinnovi?» (D-PR4). */
export const SERIES_END_LEAD_DAYS = 30;

/** From this many «è arrivato?» rows the tile offers «Sono tutti arrivati» (D-PR6). */
export const ALL_ARRIVED_MIN_ROWS = 3;

/** How far back the reminders look: a row unanswered for longer drops out (D-PR15). */
export const REMINDER_LOOKBACK_MONTHS = 12;

/** How far ahead the reminders look, so that a row after a series' last is provably absent (§ 5.6). */
export const REMINDER_LOOKAHEAD_MONTHS = 13;

/** Rows the «Da controllare» tile shows closed; the rest wait behind «Mostra le altre N» (owner, 2026-12-16). */
export const REMINDER_VISIBLE_ROWS = 3;
