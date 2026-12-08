/**
 * The device-side half of «Rielabora»: the saved PDF read again with the template that wrote the payslip (by id, not by
 * score: the document is already known) — doc/buste-paga/README.md § 13 BP8. Nothing leaves the device (D-BP1).
 */
import { extractPdfText } from '../pdfText';
import { PAYSLIP_TEMPLATES, parserTag } from '../templates';
import type { ParseResult } from '../templates';
import { applyUserMappings } from './review';
import type { PayslipSettings } from '@/types/payslip';

export type RereadResult = { ok: true; parser: string; result: ParseResult } | { ok: false; message: string };

export async function rereadPayslip(
  bytes: Uint8Array,
  parser: string,
  employerId: string,
  settings: Pick<PayslipSettings, 'codeMappings'> | null | undefined,
): Promise<RereadResult> {
  const template = PAYSLIP_TEMPLATES.find((t) => t.id === parser.split('@')[0]);
  if (!template) return { ok: false, message: 'Il modello che ha letto questo cedolino non c’è più: non posso rielaborarlo.' };
  let pages;
  try {
    pages = await extractPdfText(bytes);
  } catch {
    return { ok: false, message: 'Non riesco ad aprire il PDF conservato.' };
  }
  const result = template.parse(pages);
  return { ok: true, parser: parserTag(template), result: { ...result, data: applyUserMappings(result.data, employerId, settings) } };
}
