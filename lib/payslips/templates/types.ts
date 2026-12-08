/** Contract of a payslip template (D-BP2; doc/buste-paga/README.md § 6.4). Pure: no pdfjs, Firebase or React here. */
import type { FieldSource, PayslipData } from '@/types/payslip';
import type { PdfPage } from '../pdfText';

export interface ParseIssue {
  severity: 'error' | 'warning';
  /** Dotted path of the field, or `lines.<i>` for a line. */
  field?: string;
  /** Italian, from `payslipNarrative`. */
  message: string;
}

export interface ParseResult {
  data: PayslipData;
  sources: Record<string, FieldSource>;
  issues: ParseIssue[];
  employer: { name: string; taxCode?: string };
}

export interface PayslipTemplate {
  id: string;
  /** Bump on any change that can alter an extracted value. */
  version: number;
  label: string;
  /** 0..1 */
  detect(pages: PdfPage[]): number;
  parse(pages: PdfPage[]): ParseResult;
}
