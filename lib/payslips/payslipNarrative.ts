/** Every word the payslip checks and the extraction say (messages in Italian; doc/buste-paga/README.md § 6, § 7). */
import type { CheckId } from '@/types/payslip';

const eurFmt = new Intl.NumberFormat('it-IT', { useGrouping: 'always', style: 'currency', currency: 'EUR' });
export const eur = (n: number) => eurFmt.format(n);
/** The checks carry whole cents (D-BP10): the messages print them as euros. */
const eurC = (cents: number) => eur(cents / 100);

// D-BU13: ONE way to write whole euros. `useGrouping: 'always'` because the it-IT default puts no dot under five digits
// («36100 €»), and which ICU build does it varies.
const wholeEurFmt = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' });
/** «36.100 €» (a non-breaking space before the sign); the caller passes what it wants printed, rounded or not. */
export const wholeEuro = (n: number) => wholeEurFmt.format(n);

export const MONTH_NAMES = [
  'gennaio',
  'febbraio',
  'marzo',
  'aprile',
  'maggio',
  'giugno',
  'luglio',
  'agosto',
  'settembre',
  'ottobre',
  'novembre',
  'dicembre',
];

/** `'2026-03'` → `'marzo 2026'`. */
export function periodLabel(period: string): string {
  const [y, m] = period.split('-');
  return `${MONTH_NAMES[Number(m) - 1] ?? m} ${y}`;
}

/** What a missing or misplaced field is called on screen. */
const FIELD_LABELS: Record<string, string> = {
  period: 'il periodo',
  'inps.M.taxable': "l'imponibile INPS del mese",
  'inps.M.contributions': 'i contributi INPS del mese',
  'fiscal.M.taxable': "l'imponibile IRPEF del mese",
  'fiscal.M.grossTax': "l'IRPEF lorda del mese",
  'fiscal.M.totalDeductions': 'le detrazioni del mese',
  'fiscal.M.netTax': "l'IRPEF netta del mese",
  'deductions.M.days': 'i giorni di detrazione del mese',
  'deductions.M.employment': 'la detrazione per lavoro dipendente del mese',
  'totals.earnings': 'il totale competenze',
  'totals.deductions': 'il totale trattenute',
  'totals.netPay': 'il netto a pagare',
};
export const fieldLabel = (path: string) => FIELD_LABELS[path] ?? path;

export const issueMessages = {
  missingField: (path: string) => `Non trovo ${fieldLabel(path)}: controllalo sul PDF e inseriscilo.`,
  outOfColumn: (what: string) => `Importo fuori colonna (${what}): non so a quale campo appartiene.`,
  incompleteRow: (what: string) => `La riga ${what} è incompleta e non è stata letta.`,
  duplicateAmount: (what: string) => `Due importi per ${what}: tengo il più vicino alla colonna.`,
  notANumber: (what: string) => `Il valore di ${what} non è un numero.`,
  unclassified: (code: string) => `La voce ${code} non è classificata: scegli una categoria.`,
  noText: 'Il PDF non contiene testo: è una scansione e non posso leggerlo.',
  notSupported: 'Questo cedolino non ha un modello che conosco.',
  tie: 'Più modelli riconoscono questo cedolino: non scelgo al posto tuo.',
  noPeriod: 'Non trovo il periodo del cedolino.',
};

export const templateNotSupported = (reason: 'none' | 'tie' | 'no-text') =>
  reason === 'no-text' ? issueMessages.noText : reason === 'tie' ? issueMessages.tie : issueMessages.notSupported;

export interface CheckFacts {
  expected?: number;
  actual?: number;
  /** Q6: which cumulative figures do not add up. */
  fields?: string[];
  /** Q8: the months between the two payslips. */
  missing?: string[];
  /** Q7/Q9 context */
  percent?: number;
  range?: [number, number];
}

const pct = (n: number) => n.toFixed(2).replace('.', ',');
const UNVERIFIABLE = (what: string) => `${what}: non verificabile con i dati inseriti.`;

export const checkMessages: Record<
  CheckId,
  { ok: (f: CheckFacts) => string; fail: (f: CheckFacts) => string; unverifiable: () => string }
> = {
  Q1: {
    ok: () => 'Le competenze delle voci coincidono con il totale.',
    fail: (f) =>
      `Le competenze delle voci (${eurC(f.actual ?? 0)}) non coincidono con il totale competenze (${eurC(f.expected ?? 0)}).`,
    unverifiable: () => UNVERIFIABLE('Competenze'),
  },
  Q2: {
    ok: () => 'Le trattenute delle voci, dei contributi e delle imposte coincidono con il totale.',
    fail: (f) =>
      `Voci, contributi, fondi e imposte (${eurC(f.actual ?? 0)}) non coincidono con il totale trattenute (${eurC(f.expected ?? 0)}).`,
    unverifiable: () => UNVERIFIABLE('Trattenute'),
  },
  Q3: {
    ok: () => 'Il netto torna: competenze meno trattenute.',
    fail: (f) =>
      `Competenze meno trattenute fanno ${eurC(f.actual ?? 0)}, ma il netto indicato è ${eurC(f.expected ?? 0)}.`,
    unverifiable: () => UNVERIFIABLE('Netto'),
  },
  Q4: {
    ok: () => 'IRPEF lorda meno detrazioni dà l’IRPEF netta del mese.',
    fail: (f) =>
      `IRPEF lorda meno detrazioni fa ${eurC(f.actual ?? 0)}, ma l’IRPEF netta indicata è ${eurC(f.expected ?? 0)}.`,
    unverifiable: () => UNVERIFIABLE('IRPEF netta'),
  },
  Q5: {
    ok: () => 'Le detrazioni del mese sono la somma di quelle elencate.',
    fail: (f) =>
      `Le detrazioni elencate fanno ${eurC(f.actual ?? 0)}, ma il totale detrazioni è ${eurC(f.expected ?? 0)}.`,
    unverifiable: () => UNVERIFIABLE('Detrazioni'),
  },
  Q6: {
    ok: () => 'I progressivi dell’anno tornano con il cedolino precedente.',
    fail: (f) =>
      `I progressivi non tornano con il cedolino precedente (${(f.fields ?? []).join(', ')}): manca un mese o c’è una voce in più.`,
    unverifiable: () => UNVERIFIABLE('Progressivi'),
  },
  Q7: {
    ok: (f) => `I contributi INPS sono il ${pct(f.percent ?? 0)}% dell’imponibile.`,
    fail: (f) =>
      `I contributi INPS sono il ${pct(f.percent ?? 0)}% dell’imponibile, fuori dall’intervallo atteso (${pct((f.range?.[0] ?? 0) * 100)}–${pct((f.range?.[1] ?? 0) * 100)}%).`,
    unverifiable: () => UNVERIFIABLE('Aliquota INPS'),
  },
  Q8: {
    ok: () => 'Il periodo segue quello del cedolino precedente.',
    fail: (f) => `Mancano i cedolini di ${(f.missing ?? []).join(', ')}.`,
    unverifiable: () => 'Primo cedolino caricato: nessun periodo precedente da confrontare.',
  },
  Q9: {
    ok: () => 'L’imponibile IRPEF del mese coincide con le voci imponibili.',
    fail: (f) =>
      `Le voci imponibili danno un imponibile di ${eurC(f.actual ?? 0)}, ma il cedolino indica ${eurC(f.expected ?? 0)}.`,
    unverifiable: () => UNVERIFIABLE('Imponibile IRPEF'),
  },
  Q10: {
    ok: () => 'Il totale delle trattenute fiscali è l’IRPEF netta del mese più il conguaglio e le addizionali.',
    fail: (f) =>
      `IRPEF netta del mese, conguaglio e addizionali fanno ${eurC(f.actual ?? 0)}, ma il totale trattenute fiscali è ${eurC(f.expected ?? 0)}.`,
    unverifiable: () => UNVERIFIABLE('Trattenute fiscali'),
  },
  Q11: {
    ok: () => 'Le righe della testata sommano alla retribuzione mensile.',
    fail: (f) =>
      `Le righe della testata sommano ${eurC(f.actual ?? 0)}, ma la retribuzione mensile indicata è ${eurC(f.expected ?? 0)}.`,
    unverifiable: () => UNVERIFIABLE('Righe della testata'),
  },
};

export const manualFormErrors = {
  period: 'Indica il periodo (anno e mese).',
  required: (label: string) => `Indica ${label}.`,
  negative: (label: string) => `${label.charAt(0).toUpperCase()}${label.slice(1)} non può essere negativo.`,
};
