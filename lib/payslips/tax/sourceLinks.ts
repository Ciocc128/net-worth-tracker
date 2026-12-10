/**
 * The sources of a tax year that the page may SHOW as a link (DF1, doc/buste-paga/README.md § 17.4, D-BU14). A source is
 * structured: `{ law, url, note }`, or the app's own convention (`{ convention }`, a quadrature), which is not a source of law and
 * has no URL: it stays in the file for the tests and never reaches the screen, because a sentence used as an `href` points nowhere.
 */
import type { TaxSource } from '@/types/payslip';

export interface SourceLink {
  path: string;
  /** What the link says: «TUIR art. 13, c. 1.1». */
  law: string;
  url: string;
  note: string;
}

export function linkableSources(sources: Readonly<Record<string, TaxSource>>): SourceLink[] {
  return Object.entries(sources).flatMap(([path, source]) => ('url' in source && source.url.startsWith('https://') ? [{ path, law: source.law, url: source.url, note: source.note }] : []));
}
