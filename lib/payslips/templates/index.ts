/** The registry of templates (D-BP2; doc/buste-paga/README.md § 6.4): a static array, a new employer is a new file. */
import type { PdfPage } from '../pdfText';
import { intesaSanpaolo } from './intesaSanpaolo';
import type { PayslipTemplate } from './types';

export type { ParseIssue, ParseResult, PayslipTemplate } from './types';

export const PAYSLIP_TEMPLATES: readonly PayslipTemplate[] = [intesaSanpaolo];
export const DETECT_THRESHOLD = 0.8;

export type PickResult =
  | { template: PayslipTemplate; score: number }
  | { template: null; reason: 'none' | 'tie' | 'no-text' };

/** The template with the best score ≥ threshold; two at the same top score is a `tie`, none a `none`. */
export function pickTemplate(pages: PdfPage[], templates: readonly PayslipTemplate[] = PAYSLIP_TEMPLATES): PickResult {
  if (pages.every((p) => p.items.length === 0)) return { template: null, reason: 'no-text' };
  const scored = templates
    .map((template) => ({ template, score: template.detect(pages) }))
    .filter((s) => s.score >= DETECT_THRESHOLD)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 0) return { template: null, reason: 'none' };
  if (scored.length > 1 && Math.abs(scored[0].score - scored[1].score) < 1e-9) return { template: null, reason: 'tie' };
  return scored[0];
}

/**
 * What the reader says about a payslip's origin (D-BU, doc/buste-paga/README.md § 17 U9): the registry's name of the
 * template for a parsed one, «inserito a mano» for a typed one — never the `id@version` tag.
 */
export function templateLabel(parser: string, templates: readonly PayslipTemplate[] = PAYSLIP_TEMPLATES): string {
  if (parser === 'manual') return 'inserito a mano';
  const id = parser.split('@')[0];
  return templates.find((t) => t.id === id)?.label ?? 'un modello non più in elenco';
}

export const parserTag = (t: PayslipTemplate) => `${t.id}@${t.version}`;
