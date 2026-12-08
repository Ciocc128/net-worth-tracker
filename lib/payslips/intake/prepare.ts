/**
 * From a file to something the review window can show (doc/buste-paga/README.md § 11.2): the bytes, their hash, the text
 * of the PDF read ON THE DEVICE (D-BP1: nothing leaves it), the template that recognises it and what it reads. A PDF no
 * template recognises, or no text layer, is a `manual` preparation with the reason (§ 6.6).
 */
import { extractPdfText } from '../pdfText';
import { parserTag, pickTemplate } from '../templates';
import { templateNotSupported } from '../payslipNarrative';
import type { ParseIssue } from '../templates';
import type { FieldSource, PayslipData } from '@/types/payslip';
import { sha256Hex } from '@/lib/services/payslipService';

export type PreparedUpload =
  | {
      mode: 'parsed';
      fileName: string;
      bytes: Uint8Array;
      hash: string;
      period: string;
      templateLabel: string;
      parser: string;
      data: PayslipData;
      sources: Record<string, FieldSource>;
      issues: ParseIssue[];
      employer: { name: string; taxCode?: string };
    }
  | { mode: 'manual'; fileName: string; bytes: Uint8Array; hash: string; reason: string; period?: undefined };

export async function prepareUpload(file: File): Promise<PreparedUpload> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const hash = await sha256Hex(bytes);
  let pages;
  try {
    pages = await extractPdfText(bytes);
  } catch {
    return { mode: 'manual', fileName: file.name, bytes, hash, reason: 'Non riesco ad aprire questo file come PDF.' };
  }
  const picked = pickTemplate(pages);
  if (!picked.template) return { mode: 'manual', fileName: file.name, bytes, hash, reason: templateNotSupported(picked.reason) };
  const parsed = picked.template.parse(pages);
  return {
    mode: 'parsed',
    fileName: file.name,
    bytes,
    hash,
    period: parsed.data.period,
    templateLabel: picked.template.label,
    parser: parserTag(picked.template),
    data: parsed.data,
    sources: parsed.sources,
    issues: parsed.issues,
    employer: parsed.employer,
  };
}

/** Parsed files by period (oldest first); the manual ones, which have no period yet, keep their order after them. */
export function orderByPeriod<T extends { period?: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => (a.period ?? '9999-99').localeCompare(b.period ?? '9999-99'));
}
