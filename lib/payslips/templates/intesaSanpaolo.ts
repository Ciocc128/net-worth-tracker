/**
 * Template of the Intesa Sanpaolo payslip (D-BP2, D-BP3; doc/buste-paga/README.md § 6.5). A pure function of
 * `PdfPage[]`: no pdfjs, Firebase or React. The page is one A4 sheet of fixed geometry (`intesaSanpaoloLayout.ts`):
 * rows are found by baseline, an amount belongs to the column whose RIGHT edge is nearest (tolerance 20 pt), and
 * an amount that is near none goes to review as «importo fuori colonna».
 */
import type { FieldSource, PayslipColumn, PayslipData, PayslipLine, MacRow } from '@/types/payslip';
import { assignColumn, type ColumnAnchor } from '../columns';
import { parseItalianAmount } from '../italianNumber';
import { resolveCategory } from '../categories';
import { issueMessages } from '../payslipNarrative';
import type { PdfPage, PdfTextItem } from '../pdfText';
import { INTESA_CODES } from './intesaSanpaoloCodes';
import { INTESA_FIELDS, INTESA_HEADER_BOXES, INTESA_SALARY_BOX, INTESA_SALARY_COMPONENT_RIGHT, INTESA_VOCI } from './intesaSanpaoloLayout';
import { dotDateToIso, groupRows, textBetween } from './pageText';
import type { ParseIssue, ParseResult, PayslipTemplate } from './types';

const ROW_TOL = 1.5;
const COLUMN_TOL = 20;
const EMPLOYER_NAME = 'Intesa Sanpaolo';

const SECTION_OF: Record<string, string> = {
  inps: 'inps',
  fiscal: 'fiscale',
  deductions: 'detrazioni',
  surtaxes: 'addizionali',
  pensionFund: 'fondoPensione',
  healthFund: 'cassaSanitaria',
  tfr: 'tfr',
  totals: 'totali',
  linesTotals: 'voci',
};

/** Six fingerprints, one sixth of the score each (the dossier says five «un quinto»: it lists six); 5 of 6 passes. */
function detect(pages: PdfPage[]): number {
  const rows = groupRows(pages.flatMap((p) => p.items));
  const text = rows.map((r) => r.text).join('\n');
  const checks = [
    /INTESA SANPAOLO SpA/.test(text),
    /00799960158/.test(text),
    text.includes('COD.') && text.includes('VOCI RETRIBUTIVE'),
    /Contributi INPS/.test(text),
    /FONDI DI PREVIDENZA COMPLEMENTARE/.test(text),
    text.includes('TFR') && text.includes('Imp.TFR'),
  ];
  return checks.filter(Boolean).length / checks.length;
}

interface Row {
  y: number;
  anchors: ColumnAnchor[]; // key = dotted path of the field
}

function fieldRows(dy: number): Row[] {
  const byY = new Map<number, ColumnAnchor[]>();
  for (const [key, f] of Object.entries(INTESA_FIELDS)) {
    if (key.startsWith('linesTotals.')) continue;
    const y = Math.round((f.y + dy) * 10) / 10;
    (byY.get(y) ?? byY.set(y, []).get(y)!).push({ key, right: f.right });
  }
  return [...byY.entries()].map(([y, anchors]) => ({ y, anchors }));
}

const sourceOf = (item: PdfTextItem, page: number, key: string, extra: Partial<FieldSource> = {}): FieldSource => {
  const parts = key.split('.');
  return {
    page,
    x: item.right,
    y: item.y,
    width: item.width,
    height: item.height,
    section: SECTION_OF[parts[0]] ?? parts[0],
    column: parts[parts.length - 1],
    ...extra,
  };
};

function setPath(obj: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('.');
  let cur = obj;
  for (const p of parts.slice(0, -1)) cur = (cur[p] ??= {}) as Record<string, unknown>;
  cur[parts[parts.length - 1]] = value;
}

type Raw = Record<string, Record<string, Record<string, number> | number> | undefined>;

/** A row of MacRow when every required number is there; a partial row is dropped with a warning. */
function macRow<T>(
  raw: Record<string, number> | undefined,
  required: string[],
  label: string,
  issues: ParseIssue[],
  emptyIsZero = false,
): T | undefined {
  if (!raw) return undefined;
  // The conguaglio row C prints only what moved (R2): an empty cell is a zero, the row exists as soon as it prints one amount.
  if (emptyIsZero) return { ...Object.fromEntries(required.map((k) => [k, 0])), ...raw } as unknown as T;
  const missing = required.filter((k) => raw[k] === undefined);
  if (missing.length === 0) return raw as unknown as T;
  issues.push({ severity: 'warning', field: label, message: issueMessages.incompleteRow(label) });
  return undefined;
}

function parse(pages: PdfPage[]): ParseResult {
  const page = pages[0];
  const items = page?.items ?? [];
  const issues: ParseIssue[] = [];
  const sources: Record<string, FieldSource> = {};
  const pageNo = page?.number ?? 1;

  // The sheet may sit a few points higher or lower: align on the «RETRIBUZIONE MENSILE» label.
  const anchorLabel = items.find((i) => i.str.startsWith('RETRIBUZIONE'));
  const dy = anchorLabel && Math.abs(anchorLabel.y - INTESA_SALARY_BOX.y) <= 8 ? anchorLabel.y - INTESA_SALARY_BOX.y : 0;
  const at = (y: number) => y + dy;

  // ---- header ----
  const box = (id: string) => INTESA_HEADER_BOXES.find((b) => b.id === id)!;
  const periodBox = box('period');
  const periodItem = items.find(
    (i) => Math.abs(i.y - at(periodBox.y)) <= 2 && i.x >= periodBox.x - 10 && /^\d{2}\/\d{4}$/.test(i.str.trim()),
  );
  let period = '';
  if (periodItem) {
    const [mm, yyyy] = periodItem.str.trim().split('/');
    period = `${yyyy}-${mm}`;
    sources.period = sourceOf(periodItem, pageNo, 'period', { section: 'testata' });
  } else issues.push({ severity: 'error', field: 'period', message: issueMessages.noPeriod });

  const dateAt = (fromX: number, toX: number, y: number): string | undefined => {
    const it = items.find((i) => Math.abs(i.y - at(y)) <= 2 && i.x >= fromX && i.x < toX && dotDateToIso(i.str) !== null);
    return it ? (dotDateToIso(it.str) ?? undefined) : undefined;
  };
  const hire = box('hireDate');
  const group = box('groupDate');
  const hireDate = dateAt(hire.x - 2, group.x - 5, hire.y);
  // «DATA CESS» sits at x 321: the end date, when there is one.
  const contractEndDate = dateAt(319, 352, hire.y);
  const qual = box('qualificationContract');
  const qualEco = box('qualificationEconomic');
  const qualification = textBetween(items, at(qual.y), qual.x - 2, qualEco.x - 3) || undefined;
  const ccnlBox = box('ccnl');
  const ccnl = textBetween(items, at(ccnlBox.y), ccnlBox.x - 2, 470) || undefined;
  const ctBox = box('contractType');
  const contractType = textBetween(items, at(ctBox.y), ctBox.x - 2, 600) || undefined;
  const partText = textBetween(items, at(ctBox.y), 352, 405).toUpperCase();
  const partTime = partText === 'SI' || partText === 'SÌ' ? true : partText === 'NO' ? false : undefined;
  const valueBox = box('valueDate');
  const valueDate = dateAt(valueBox.x - 2, valueBox.x + 60, valueBox.y);

  let monthlySalary: number | undefined;
  {
    const anchors = [{ key: 'monthlySalary', right: INTESA_SALARY_BOX.right }];
    for (const it of items) {
      if (Math.abs(it.y - at(INTESA_SALARY_BOX.y)) > 2 || it.x > 300) continue;
      const v = parseItalianAmount(it.str);
      if (v !== null && assignColumn(it, anchors, COLUMN_TOL)) {
        monthlySalary = v;
        sources.monthlySalary = sourceOf(it, pageNo, 'monthlySalary', { section: 'testata' });
      }
    }
  }

  // The header's rows above «RETRIBUZIONE MENSILE»: label on the left, amount right-aligned near x 263 (§ 21.5 R3).
  const salaryComponents: { label: string; amount: number }[] = [];
  {
    const rows = groupRows(
      items.filter((i) => i.x < 290 && i.y > at(INTESA_SALARY_BOX.y) + 60 && i.y < at(INTESA_SALARY_BOX.y) + 126),
      ROW_TOL,
    );
    for (const row of rows) {
      const amountItem = row.items.find((i) => parseItalianAmount(i.str) !== null && Math.abs(i.right - INTESA_SALARY_COMPONENT_RIGHT) <= COLUMN_TOL);
      if (!amountItem) continue;
      const label = row.items
        .filter((i) => i.x < 200)
        .map((i) => i.str.trim())
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!label) continue;
      salaryComponents.push({ label, amount: parseItalianAmount(amountItem.str) as number });
    }
  }

  // The IBAN is cut to its last four characters at once: the whole string never leaves this function (D-BP6).
  let ibanLast4: string | undefined;
  {
    const ib = box('iban');
    const it = items.find((i) => Math.abs(i.y - at(ib.y)) <= 2 && i.x >= ib.x - 10 && /^IT\d{2}[A-Z0-9 ]{10,}$/.test(i.str.trim()));
    if (it) {
      ibanLast4 = it.str.replace(/\s/g, '').slice(-4);
      sources.ibanLast4 = sourceOf(it, pageNo, 'ibanLast4', { section: 'testata' });
    }
  }

  const cfItem = items.find((i) => /^\d{11}$/.test(i.str.trim()) && Math.abs(i.y - at(805.1)) <= 2 && i.x < 200);
  const employer = { name: EMPLOYER_NAME, ...(cfItem ? { taxCode: cfItem.str.trim() } : {}) };

  // ---- the sections below the voci: one row of anchors per baseline ----
  const raw: Raw = {};
  const amounts = items.filter((i) => parseItalianAmount(i.str) !== null);
  const belowVoci = at(INTESA_VOCI.totalsY) - 3;
  for (const row of fieldRows(dy)) {
    const taken = new Map<string, { item: PdfTextItem; distance: number }>();
    for (const it of amounts) {
      if (Math.abs(it.y - row.y) > ROW_TOL || it.y >= belowVoci) continue;
      const hit = assignColumn(it, row.anchors, COLUMN_TOL);
      if (!hit) {
        issues.push({ severity: 'warning', field: row.anchors[0].key, message: issueMessages.outOfColumn(it.str.trim()) });
        continue;
      }
      const prev = taken.get(hit.key);
      if (prev) {
        issues.push({ severity: 'warning', field: hit.key, message: issueMessages.duplicateAmount(hit.key) });
        if (prev.distance <= hit.distance) continue;
      }
      taken.set(hit.key, { item: it, distance: hit.distance });
    }
    for (const [key, { item }] of taken) {
      setPath(raw as Record<string, unknown>, key, parseItalianAmount(item.str));
      const parts = key.split('.');
      sources[key] = sourceOf(item, pageNo, key, MAC.has(parts[1]) ? { row: parts[1] } : {});
    }
  }

  // ---- voci ----
  const lines: PayslipLine[] = [];
  const vociAnchors: ColumnAnchor[] = Object.entries(INTESA_VOCI.headerRights).map(([key, right]) => ({ key, right }));
  const vociRows = groupRows(
    items.filter((i) => i.y < at(INTESA_VOCI.headerY) - 3 && i.y > at(INTESA_VOCI.totalsY) + 3),
    ROW_TOL,
  );
  for (const row of vociRows) {
    const codeItem = row.items.find((i) => i.x < 20);
    if (!codeItem) continue;
    const code = codeItem.str.trim();
    const description = row.items
      .filter((i) => i.x >= 35 && i.x < 235)
      .map((i) => i.str.trim())
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    const refItem = row.items.find((i) => i.x >= 235 && i.x < 266 && /^\d{2}\/\d{2}$/.test(i.str.trim()));
    const flags: string[] = [];
    for (const it of row.items.filter((i) => i.x >= 266 && i.x < 290 && /^X(\s+X)*$/.test(i.str.trim()))) {
      const charWidth = it.width / it.str.length;
      [...it.str].forEach((ch, idx) => {
        if (ch !== 'X') return;
        const x = it.x + idx * charWidth;
        const k = INTESA_VOCI.flagXs.reduce((best, fx, n) => (Math.abs(fx - x) < Math.abs(INTESA_VOCI.flagXs[best] - x) ? n : best), 0);
        flags.push(['P', 'F'][k]);
      });
    }
    const index = lines.length;
    const cell: Partial<Record<'quantity' | 'unitAmount' | PayslipColumn, { value: number; item: PdfTextItem }>> = {};
    for (const it of row.items.filter((i) => i.x >= 290)) {
      const v = parseItalianAmount(it.str);
      if (v === null) {
        issues.push({ severity: 'warning', field: `lines.${index}`, message: issueMessages.notANumber(`${code}`) });
        continue;
      }
      const hit = assignColumn(it, vociAnchors, COLUMN_TOL);
      if (!hit) {
        issues.push({ severity: 'warning', field: `lines.${index}`, message: issueMessages.outOfColumn(`${code} ${it.str.trim()}`) });
        continue;
      }
      cell[hit.key as keyof typeof cell] = { value: v, item: it };
    }
    const amountCol = (['earning', 'deduction', 'figurative'] as const).find((c) => cell[c]);
    const cat = resolveCategory(undefined, code, undefined, INTESA_CODES);
    if (cat.source === 'none') issues.push({ severity: 'warning', field: `lines.${index}`, message: issueMessages.unclassified(code) });
    const line: PayslipLine = { code, description, category: cat.category, oneOff: cat.oneOff };
    if (cat.invertSign) line.invertSign = true;
    if (refItem) line.referenceMonth = refItem.str.trim();
    if (flags.length) line.flags = flags;
    if (cell.quantity) line.quantity = cell.quantity.value;
    if (cell.unitAmount) line.unitAmount = cell.unitAmount.value;
    if (amountCol) {
      line.amount = cell[amountCol]!.value;
      line.column = amountCol;
    }
    for (const k of ['quantity', 'unitAmount', 'amount'] as const) {
      const src = k === 'amount' ? (amountCol ? cell[amountCol] : undefined) : cell[k];
      if (src) sources[`lines.${index}.${k}`] = sourceOf(src.item, pageNo, `lines.${index}.${k}`, { section: 'voci', row: code, column: k === 'amount' ? amountCol : k });
    }
    lines.push(line);
  }

  const linesTotals = { deductions: 0, earnings: 0 };
  {
    const totalsRow = at(INTESA_VOCI.totalsY);
    const anchors = vociAnchors.filter((a) => a.key === 'deduction' || a.key === 'earning');
    for (const it of amounts.filter((i) => Math.abs(i.y - totalsRow) <= ROW_TOL)) {
      const hit = assignColumn(it, anchors, COLUMN_TOL);
      if (!hit) {
        issues.push({ severity: 'warning', field: 'linesTotals', message: issueMessages.outOfColumn(it.str.trim()) });
        continue;
      }
      const key = hit.key === 'earning' ? 'earnings' : 'deductions';
      linesTotals[key] = parseItalianAmount(it.str) ?? 0;
      sources[`linesTotals.${key}`] = sourceOf(it, pageNo, `linesTotals.${key}`);
    }
  }

  // ---- compose ----
  const rawSection = (name: string) => raw[name] as Record<string, Record<string, number>> | undefined;
  const mac = <T,>(section: string, required: string[], mustHaveM: boolean): MacRow<T> => {
    const out: MacRow<T> = {};
    for (const r of ['M', 'A', 'C'] as const) {
      const row = macRow<T>(rawSection(section)?.[r], required, `${section}.${r}`, issues, r === 'C');
      if (row) out[r] = row;
    }
    if (mustHaveM && !out.M) {
      for (const k of required) {
        if (rawSection(section)?.M?.[k] === undefined) issues.push({ severity: 'error', field: `${section}.M.${k}`, message: issueMessages.missingField(`${section}.M.${k}`) });
      }
    }
    return out;
  };
  const flat = <T,>(name: string): T | undefined => (raw[name] ? (raw[name] as unknown as T) : undefined);
  const totalsRaw = (raw.totals ?? {}) as Record<string, number>;
  for (const k of ['earnings', 'deductions']) {
    if (totalsRaw[k] === undefined) issues.push({ severity: 'error', field: `totals.${k}`, message: issueMessages.missingField(`totals.${k}`) });
  }
  if (totalsRaw.netPay === undefined && totalsRaw.netIncapacity === undefined) {
    issues.push({ severity: 'error', field: 'totals.netPay', message: issueMessages.missingField('totals.netPay') });
  }
  const t = (k: string) => totalsRaw[k] ?? 0; // an empty cell prints nothing: it is a zero

  const data: PayslipData = {
    period,
    lines,
    linesTotals,
    inps: mac('inps', ['taxable', 'contributions'], true),
    fiscal: mac('fiscal', ['taxable', 'grossTax', 'totalDeductions', 'netTax'], true),
    surtaxes: mac('surtaxes', [], false),
    deductions: mac('deductions', ['days', 'employment'], true),
    totals: {
      socialSecurity: t('socialSecurity'),
      fundsAndHealth: t('fundsAndHealth'),
      fiscal: t('fiscal'),
      deductions: t('deductions'),
      earnings: t('earnings'),
      netPay: t('netPay'),
      netIncapacity: t('netIncapacity'),
    },
  };
  const optional = {
    valueDate,
    hireDate,
    contractEndDate,
    qualification,
    ccnl,
    contractType,
    partTime,
    monthlySalary,
    salaryComponents: salaryComponents.length ? salaryComponents : undefined,
    ibanLast4,
    pensionFund: flat<PayslipData['pensionFund']>('pensionFund'),
    healthFund: flat<PayslipData['healthFund']>('healthFund'),
    tfr: flat<PayslipData['tfr']>('tfr'),
  };
  for (const [k, v] of Object.entries(optional)) if (v !== undefined) (data as unknown as Record<string, unknown>)[k] = v;

  return { data, sources, issues, employer };
}

const MAC = new Set(['M', 'A', 'C']);

export const intesaSanpaolo: PayslipTemplate = {
  id: 'intesa-sanpaolo',
  version: 2, // v2 (DB1): the C rows, the minus in tail, the header's components, invertSign
  label: 'Intesa Sanpaolo',
  detect,
  parse,
};

