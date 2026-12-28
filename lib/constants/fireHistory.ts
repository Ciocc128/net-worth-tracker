/**
 * Months the FIRE history reads behind the first snapshot: its first point is a trailing
 * twelve-month spending figure. Read by the window (lib/utils/expenseWindows.ts) and by `buildFIREData`
 * (lib/services/fireService.ts), which Impostazioni loads without ever reading a window.
 */
export const FIRE_HISTORY_LOOKBACK_MONTHS = 11;
