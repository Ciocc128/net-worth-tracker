/**
 * Draws a synthetic Intesa Sanpaolo payslip from a `PayslipData` and the layout skeleton
 * (`intesa-layout.json`): Courier 8 pt, amounts right-aligned on the field's right edge (doc/buste-paga/README.md § 13).
 * Deterministic: no clock, no random id, fixed PDF metadata.
 */
import { PDFDocument, StandardFonts } from 'pdf-lib';
import layout from './intesa-layout.json';
import { SYNTHETIC_HEADER } from './scenarios';
import type { PayslipData, PayslipLine } from '@/types/payslip';

export interface Placement {
  /** The text as drawn. */
  text: string;
  /** Right edge for amounts, left edge for text. */
  edge: number;
  y: number;
  kind: 'amount' | 'text';
  /** Field path in `PayslipData` or a voci coordinate, for the tests. */
  key: string;
  /** For voci amounts: the column of the scenario. */
  column?: string;
}

/** `-1.000,00`, or `1.000,00-` with `trailing`: the conguaglio rows C print the minus in tail (§ 21.5 R1). */
const money = (n: number, trailing = false) => {
  const neg = n < 0;
  const [int, dec] = Math.abs(n).toFixed(2).split('.');
  const body = `${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`;
  return neg ? (trailing ? `${body}-` : `-${body}`) : body;
};
const decimal = (n: number, d: number) => n.toFixed(d).replace('.', ',');
const dotDate = (iso: string) => iso.split('-').reverse().join('.');

type Fields = typeof layout.fields;
const fieldAt = (key: string) => (layout.fields as Fields)[key as keyof Fields] as { right: number; y: number } | undefined;

/** Every amount and text the page carries, with where it goes. The PDF is drawn from this list. */
export function buildPlacements(d: PayslipData): Placement[] {
  const out: Placement[] = [];
  const amount = (key: string, n: number | undefined, fmt: (n: number) => string = money) => {
    if (n === undefined) return;
    // row C prints only what moved: an empty days, INPS base or contribution cell stays blank (R2)
    if (n === 0 && /^(inps\.C\.(taxable|contributions)|deductions\.C\.days)$/.test(key)) return;
    if (key.includes('.C.') && fmt === money) fmt = (x) => money(x, true);
    const f = fieldAt(key);
    if (!f) throw new Error(`no field ${key} in the layout`);
    out.push({ text: fmt(n), edge: f.right, y: f.y, kind: 'amount', key });
  };
  const hb = (id: string) => layout.headerBoxes.find((b) => b.id === id)!;
  const text = (id: string, s: string, key: string) => out.push({ text: s, edge: hb(id).x, y: hb(id).y, kind: 'text', key });

  // header block (invented identity)
  const [yyyy, mm] = d.period.split('-');
  text('period', `${mm}/${yyyy}`, 'period');
  text('hireDate', dotDate(d.hireDate!), 'hireDate');
  text('qualificationContract', d.qualification!, 'qualification');
  text('qualificationEconomic', d.qualification!, 'qualification');
  text('contractType', d.contractType!, 'contractType');
  text('ccnl', d.ccnl!, 'ccnl');
  text('iban', SYNTHETIC_HEADER.iban, 'ibanLast4');
  text('valueDate', dotDate(d.valueDate!), 'valueDate');
  out.push({ text: SYNTHETIC_HEADER.taxCode, edge: 13.9, y: 781.7, kind: 'text', key: 'header.taxCode' });
  out.push({ text: SYNTHETIC_HEADER.surname, edge: 297.1, y: 750.1, kind: 'text', key: 'header.surname' });
  out.push({ text: SYNTHETIC_HEADER.name, edge: 297.1, y: 742.3, kind: 'text', key: 'header.name' });
  out.push({ text: money(d.monthlySalary!), edge: layout.salaryBox.right, y: layout.salaryBox.y, kind: 'amount', key: 'monthlySalary' });

  // the header's component rows, above «RETRIBUZIONE MENSILE»
  (d.salaryComponents ?? []).forEach((comp, i) => {
    const y = Math.round((layout.salaryComponents.firstY - i * layout.salaryComponents.pitch) * 10) / 10;
    out.push({ text: comp.label, edge: layout.salaryComponents.labelX, y, kind: 'text', key: `salaryComponents.${i}.label` });
    out.push({ text: money(comp.amount), edge: layout.salaryComponents.right, y, kind: 'amount', key: `salaryComponents.${i}.amount` });
  });

  // voci
  const v = layout.voci;
  d.lines.forEach((l: PayslipLine, i) => {
    const y = Math.round((v.firstRowY - i * v.rowPitch) * 10) / 10;
    out.push({ text: l.code, edge: v.codeX, y, kind: 'text', key: `lines.${i}.code` });
    out.push({ text: l.description, edge: v.descriptionX, y, kind: 'text', key: `lines.${i}.description` });
    if (l.referenceMonth) out.push({ text: l.referenceMonth, edge: v.referenceMonthX, y, kind: 'text', key: `lines.${i}.referenceMonth` });
    (l.flags ?? []).forEach((_, k) => out.push({ text: 'X', edge: v.flagXs[k], y, kind: 'text', key: `lines.${i}.flags.${k}` }));
    const col = (key: string, n: number | undefined, right: number, fmt: (n: number) => string, column: string) => {
      if (n !== undefined) out.push({ text: fmt(n), edge: right, y, kind: 'amount', key: `lines.${i}.${key}`, column });
    };
    col('quantity', l.quantity, v.columns.quantity, (n) => decimal(n, 2), 'quantity');
    col('unitAmount', l.unitAmount, v.columns.unitAmount, (n) => decimal(n, Math.max(2, String(n).split('.')[1]?.length ?? 0)), 'unitAmount');
    if (l.amount !== undefined && l.column) col('amount', l.amount, v.columns[l.column === 'earning' ? 'earning' : l.column === 'deduction' ? 'deduction' : 'figurative'], money, l.column);
  });
  amount('linesTotals.deductions', d.linesTotals.deductions);
  amount('linesTotals.earnings', d.linesTotals.earnings);

  // MacRow sections
  for (const r of ['M', 'A', 'C'] as const) {
    const i = d.inps[r];
    if (i) {
      amount(`inps.${r}.taxable`, i.taxable);
      amount(`inps.${r}.contributions`, i.contributions);
      amount(`inps.${r}.ivs1pct`, i.ivs1pct);
    }
    const f = d.fiscal[r];
    if (f) {
      amount(`fiscal.${r}.taxable`, f.taxable);
      amount(`fiscal.${r}.deductionsTaxable`, f.deductionsTaxable);
      amount(`fiscal.${r}.separateTaxable`, f.separateTaxable);
      amount(`fiscal.${r}.grossTax`, f.grossTax);
      amount(`fiscal.${r}.totalDeductions`, f.totalDeductions);
      amount(`fiscal.${r}.netTax`, f.netTax);
    }
    const dd = d.deductions[r];
    if (dd) {
      amount(`deductions.${r}.days`, dd.days, (n) => decimal(n, 2));
      amount(`deductions.${r}.employment`, dd.employment);
      amount(`deductions.${r}.spouse`, dd.spouse);
      amount(`deductions.${r}.children`, dd.children);
      amount(`deductions.${r}.charges`, dd.charges);
      amount(`deductions.${r}.notEnjoyed`, dd.notEnjoyed);
    }
  }
  for (const k of ['regionalPrev', 'regionalCurr', 'municipalPrev', 'municipalCurr', 'municipalAdvance'] as const) amount(`surtaxes.M.${k}`, d.surtaxes.M?.[k]);
  for (const k of ['taxable', 'employer', 'employee', 'extra', 'exemptTotal', 'subjectTotal'] as const) amount(`pensionFund.${k}`, d.pensionFund?.[k]);
  for (const k of ['taxable', 'employer', 'employee'] as const) amount(`healthFund.${k}`, d.healthFund?.[k]);
  amount('healthFund.percent', d.healthFund?.percent);
  for (const k of ['taxable', 'month', 'monthToFund', 'monthToTreasury', 'year', 'yearToFund', 'yearToTreasury', 'gross', 'net'] as const) amount(`tfr.${k}`, d.tfr?.[k]);
  amount('tfr.rate', d.tfr?.rate);
  for (const k of ['socialSecurity', 'fundsAndHealth', 'fiscal', 'deductions', 'earnings', 'netPay', 'netIncapacity'] as const) {
    // an empty cell prints nothing: a zero net (incapienza) and a zero incapacity stay blank, as on the real page
    if (d.totals[k] !== 0 || k === 'deductions' || k === 'earnings') amount(`totals.${k}`, d.totals[k]);
  }
  return out;
}

/** Whole page: labels from the skeleton, then the placements. */
export async function renderPayslipPdf(d: PayslipData): Promise<{ bytes: Uint8Array; placements: Placement[] }> {
  const doc = await PDFDocument.create();
  doc.setTitle('Cedolino sintetico');
  doc.setProducer('payslip-fixtures');
  doc.setCreator('payslip-fixtures');
  const epoch = new Date(Date.UTC(2026, 0, 1));
  doc.setCreationDate(epoch);
  doc.setModificationDate(epoch);
  const font = await doc.embedFont(StandardFonts.Courier);
  const page = doc.addPage([layout.page.width, layout.page.height]);
  const size = layout.font.size;
  for (const l of layout.labels) page.drawText(l.str, { x: l.x, y: l.y, size, font });
  const placements = buildPlacements(d);
  for (const p of placements) {
    const s = p.key === 'ibanLast4' ? 7 : size;
    const w = font.widthOfTextAtSize(p.text, s);
    page.drawText(p.text, { x: p.kind === 'amount' ? p.edge - w : p.edge, y: p.y, size: s, font });
  }
  return { bytes: await doc.save({ useObjectStreams: false, updateFieldAppearances: false }), placements };
}
