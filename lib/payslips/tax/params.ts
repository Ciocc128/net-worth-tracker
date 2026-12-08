/**
 * Which tax parameters a year uses (doc/buste-paga/README.md § 9.1, D-BP7): the year's own file, or the latest one
 * available with `fallbackFrom` set; then the user's corrections merged field by field (an array is replaced whole).
 */
import type { TaxYearOverrides, TaxYearParams } from '@/types/payslip';
import { TAX_YEAR_2026 } from './years/2026';

export const TAX_YEARS: readonly TaxYearParams[] = [TAX_YEAR_2026];

export interface ResolvedTaxYear {
  params: TaxYearParams;
  /** Set when the asked year has no file: the year whose numbers are used instead. */
  fallbackFrom?: number;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function mergeDeep<T>(base: T, patch: unknown): T {
  if (!isPlainObject(patch) || !isPlainObject(base)) return (patch === undefined ? base : (patch as T));
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    out[key] = isPlainObject(value) && isPlainObject(out[key]) ? mergeDeep(out[key], value) : value;
  }
  return out as T;
}

export function resolveTaxYear(year: number, overrides?: TaxYearOverrides): ResolvedTaxYear {
  const sorted = [...TAX_YEARS].sort((a, b) => a.year - b.year);
  const own = sorted.find((p) => p.year === year);
  const base = own ?? [...sorted].reverse().find((p) => p.year < year) ?? sorted[sorted.length - 1];
  const params = overrides ? mergeDeep(base, overrides) : base;
  return own ? { params } : { params, fallbackFrom: base.year };
}

export function daysInYear(year: number): number {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
}
