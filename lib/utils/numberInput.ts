/**
 * Reading a typed figure: the ONE rule of every field where an amount, a quantity, a price or a
 * percentage is written (doc/specs/virgola-importi.md § 3–4). Pure, no browser, no zod: the field is
 * `components/ui/number-field.tsx`, the form schema `numberFieldSchema.ts`.
 *
 * `readNumber` accepts only a text with ONE reading; everything else comes back with a reason, never as
 * empty, zero or `NaN`. `NumberDraft` is what a form keeps while a figure is being written: the text, its
 * reading, and the figure the app put there at full precision, so a field nobody touched saves the number
 * it was opened with and not the one it shows.
 */

// ─── The rule of a field ──────────────────────────────────────────────────────

/** `euro` 2 decimals · `precise` (quantities, prices, coefficients) 8 · `percent` 4 · `integer` 0. */
export type NumberKind = 'euro' | 'precise' | 'percent' | 'integer';
export type NumberUnit = '€' | '%';

export interface NumberRule {
  kind: NumberKind;
  /** The field admits a negative figure. */
  signed?: boolean;
  /** The unit the text may carry; the kind's own when absent, `null` for none. */
  unit?: NumberUnit | null;
  /** The most decimals; the kind's own when absent. */
  decimals?: number;
  /** Fixed decimals the field SHOWS (a correlation shows two); what was read or saved keeps its precision. */
  shown?: number;
  /** The FIXED limits of the field: they settle a pasted «12,500» (D-VI6). Enforced by the form, not here. */
  min?: number;
  max?: number;
}

const KIND_DECIMALS: Record<NumberKind, number> = { euro: 2, precise: 8, percent: 4, integer: 0 };
const KIND_UNIT: Record<NumberKind, NumberUnit | null> = { euro: '€', precise: null, percent: '%', integer: null };

export const decimalsOf = (rule: NumberRule) => rule.decimals ?? KIND_DECIMALS[rule.kind];
export const unitOf = (rule: NumberRule) => (rule.unit === undefined ? KIND_UNIT[rule.kind] : rule.unit);

export const EURO: NumberRule = { kind: 'euro' };
/** Quantities, coefficients, a leverage: a figure with no unit. */
export const PRECISE: NumberRule = { kind: 'precise' };
/** A share from 0 to 100. */
export const PERCENT: NumberRule = { kind: 'percent', min: 0, max: 100 };

const isEur = (currency: string | undefined) => (currency || 'EUR').trim().toUpperCase() === 'EUR';
// Module constants, so a rule is the same object at every render and an effect can depend on it.
const PRICE_EUR: NumberRule = { kind: 'precise', unit: '€' };
const PRICE_QUOTE: NumberRule = { kind: 'precise', unit: '%' };
const AMOUNT_OTHER: NumberRule = { kind: 'euro', unit: null };

/** A price: euro, a bond's quote in % of par, or another currency, which only the label names. */
export const priceRule = (currency: string | undefined, isQuotedInPercent = false): NumberRule =>
  isQuotedInPercent ? PRICE_QUOTE : isEur(currency) ? PRICE_EUR : PRECISE;
/** An amount of money: two decimals, with «€» only where the money is euro. */
export const amountRule = (currency: string | undefined): NumberRule => (isEur(currency) ? EURO : AMOUNT_OTHER);

// ─── Reading ──────────────────────────────────────────────────────────────────

export type NumberProblem = 'unreadable' | 'cells' | 'unit' | 'ambiguous' | 'decimals' | 'precision' | 'negative';

export type NumberReading =
  | { status: 'empty' }
  | { status: 'value'; value: number }
  | { status: 'invalid'; reason: NumberProblem };

const invalid = (reason: NumberProblem): NumberReading => ({ status: 'invalid', reason });

/** The one line break a copied cell ends with. */
const CELL_END = /\r?\n$/;
const BETWEEN_CELLS = /[\t\n\r\v\f\u2028\u2029]/;
/** Every space a bank or a sheet puts in a figure, narrow and non-breaking ones included. */
const ANY_SPACE = /[\u0020\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g;
const UNIT_AT_START = /^(€|%|\$|£|¥|eur|usd|gbp|chf)/i;
const UNIT_AT_END = /(€|%|\$|£|¥|eur|usd|gbp|chf)$/i;

/** Whether a copied text is more than one cell: a line break or a tab beyond the final one. */
export function holdsSeveralCells(text: string): boolean {
  return BETWEEN_CELLS.test(text.replace(CELL_END, ''));
}

// The shapes of § 3, step 3, on the digits alone. They do not overlap: the order does not matter.
const WHOLE = /^(\d+)[.,]?$/; //                                  F1  1234 · 5,
const COMMA_DECIMAL = /^(\d*),(\d+)$/; //                         F2  1234,5
const ONE_DOT_GROUP = /^[1-9]\d{0,2}\.\d{3}$/; //                 F3  1.234
const DOT_GROUPS = /^([1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d+))?$/; //  F4  1.234.567 · 1.234,5 (F3 taken out first)
const SPACE_GROUPS = /^([1-9]\d{0,2}(?: \d{3})+)(?:,(\d+))?$/; // F5  1 234,50
const COMMA_GROUPS = /^([1-9]\d{0,2}(?:,\d{3})+)\.(\d+)$/; //     F6  1,234.50
const DOT_DECIMAL = /^(\d*)\.(\d+)$/; //                          F7  12.5
const ONE_COMMA_GROUP = /^[1-9]\d{0,2},\d{3}$/; //                    1,234 pasted (D-VI6)

const MAX_WHOLE_DIGITS = 12;

/** The sign and the unit taken off the two ends; `null` when either appears twice. */
function unwrap(text: string): { digits: string; negative: boolean; unit: string | null } | null {
  let digits = text.trim();
  let negative = false;
  let unit: string | null = null;
  for (let changed = true; changed; ) {
    changed = false;
    if (digits.startsWith('-') || digits.endsWith('-')) {
      if (negative) return null;
      negative = true;
      digits = (digits.startsWith('-') ? digits.slice(1) : digits.slice(0, -1)).trim();
      changed = true;
    }
    const found = UNIT_AT_START.exec(digits) ?? UNIT_AT_END.exec(digits);
    if (found) {
      if (unit !== null) return null;
      unit = found[1].toUpperCase();
      digits = (found.index === 0 ? digits.slice(found[1].length) : digits.slice(0, found.index)).trim();
      changed = true;
    }
  }
  return { digits, negative, unit: unit === 'EUR' ? '€' : unit };
}

const inLimits = (value: number, rule: NumberRule) => value >= (rule.min ?? -Infinity) && value <= (rule.max ?? Infinity);

/** The two figures «1,234» or «1.234» can stand for, the decimal one first. */
function bothReadings(digits: string, negative: boolean): [number, number] {
  const sign = negative ? -1 : 1;
  return [sign * Number(digits.replace(',', '.')), sign * Number(digits.replace(/[.,]/, ''))];
}

/**
 * A text to a figure. `pasted` when the WHOLE text of the field comes from a paste: «1,234» may then be an
 * English thousand, and is asked about when both readings fit the field's limits (D-VI6).
 */
export function readNumber(text: string, rule: NumberRule, { pasted = false }: { pasted?: boolean } = {}): NumberReading {
  if (holdsSeveralCells(text)) return invalid('cells');
  const clean = text.replace(CELL_END, '').replace(ANY_SPACE, ' ').replace(/[−–]/g, '-').trim();
  if (clean === '') return { status: 'empty' };

  const parts = unwrap(clean);
  if (parts === null || !/\d/.test(parts.digits)) return invalid('unreadable');
  const { digits, negative } = parts;

  let whole: string;
  let decimals = '';
  let ambiguous = false;
  let match: RegExpExecArray | null;
  if ((match = WHOLE.exec(digits))) whole = match[1];
  else if ((match = COMMA_DECIMAL.exec(digits))) {
    [, whole, decimals] = match;
    ambiguous =
      pasted &&
      (rule.kind === 'precise' || rule.kind === 'percent') &&
      ONE_COMMA_GROUP.test(digits) &&
      bothReadings(digits, negative).every((value) => inLimits(value, rule));
  } else if (ONE_DOT_GROUP.test(digits)) {
    whole = digits.replace('.', '');
    ambiguous = rule.kind === 'precise' || rule.kind === 'percent';
  } else if ((match = DOT_GROUPS.exec(digits) ?? SPACE_GROUPS.exec(digits) ?? COMMA_GROUPS.exec(digits) ?? DOT_DECIMAL.exec(digits))) {
    whole = match[1].replace(/[., ]/g, '');
    decimals = match[2] ?? '';
  } else return invalid('unreadable');

  if (parts.unit !== null && parts.unit !== unitOf(rule)) return invalid('unit');
  whole = whole.replace(/^0+(?=\d)/, '') || '0';
  if (whole.length > MAX_WHOLE_DIGITS) return invalid('unreadable');
  const isZero = !/[1-9]/.test(whole + decimals);
  if (negative && !isZero && !rule.signed) return invalid('negative');
  if (ambiguous) return invalid('ambiguous');
  if (decimals.length > decimalsOf(rule)) return invalid('decimals');

  const written = decimals ? `${whole}.${decimals}` : whole;
  const magnitude = Number(written);
  if (magnitude.toFixed(decimals.length) !== written) return invalid('precision');
  return { status: 'value', value: negative && !isZero ? -magnitude : magnitude };
}

// ─── Writing ──────────────────────────────────────────────────────────────────

const formatters = new Map<string, Intl.NumberFormat>();

function write(value: number, rule: NumberRule, grouped: boolean): string {
  const max = rule.shown ?? decimalsOf(rule);
  const rounded = Number(value.toFixed(max));
  // Euro: whole, or with both cents. The other kinds: the decimals the figure needs.
  const min = rule.shown ?? (rule.kind === 'euro' && !Number.isInteger(rounded) ? max : 0);
  const key = `${grouped}|${min}|${max}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat('it-IT', { useGrouping: grouped ? 'always' : false, minimumFractionDigits: min, maximumFractionDigits: max });
    formatters.set(key, formatter);
  }
  return formatter.format(Object.is(rounded, -0) || rounded === 0 ? 0 : value);
}

/** The text of a field at rest: «1.234,50» (D-SM1). */
export const groupedText = (value: number, rule: NumberRule) => write(value, rule, true);
/** The text of a field being edited: digits and comma only, so a typed digit never breaks a group. */
export const plainText = (value: number, rule: NumberRule) => write(value, rule, false);

// ─── The draft of a field ─────────────────────────────────────────────────────

export interface NumberDraft {
  /** What is seen while writing. */
  text: string;
  /** The figure read or computed by the app, at full precision; null when there was none. */
  origin: number | null;
  /** How the app wrote `origin` in the field. */
  originText: string;
  /** The reading of `text`, renewed at every key. */
  reading: NumberReading;
  /** The last figure that could be read: for previews only, never for a save. */
  lastValid: number | null;
  /** Written by the user (a key, a paste, ±, a drop), never by the app, a focus or a blur. */
  edited: boolean;
  /**
   * The whole text came from a paste. Kept whatever the text read as: «1,234» refused on an account for its
   * decimals has two readings again once the account becomes an ETF (D-VI6).
   */
  pasted?: true;
}

export const EMPTY_DRAFT: NumberDraft = {
  text: '',
  origin: null,
  originText: '',
  reading: { status: 'empty' },
  lastValid: null,
  edited: false,
};

/** The draft of a figure the app puts in the field: at an opening, or later («Usa», another fund). */
export function seedDraft(value: number | null | undefined, rule: NumberRule): NumberDraft {
  if (value === null || value === undefined || !Number.isFinite(value)) return EMPTY_DRAFT;
  const text = plainText(value, rule);
  return { text, origin: value, originText: text, reading: { status: 'value', value }, lastValid: value, edited: false };
}

/** The draft after the user has written, pasted or dropped `text`. */
export function typeDraft(draft: NumberDraft, text: string, rule: NumberRule, options?: { pasted?: boolean }): NumberDraft {
  const reading = readNumber(text, rule, options);
  return {
    ...draft,
    text,
    reading,
    lastValid: reading.status === 'value' ? reading.value : draft.lastValid,
    edited: true,
    pasted: options?.pasted ? true : undefined,
  };
}

/** Several cells pasted: the text stays, and nothing is saved until something else is written. */
export function refuseCells(draft: NumberDraft): NumberDraft {
  return { ...draft, reading: invalid('cells'), edited: true };
}

/** The ± button; on an empty field it prepares the minus of the figure to come. */
export function toggleSign(draft: NumberDraft, rule: NumberRule): NumberDraft {
  const text = draft.text.trim().replace(/[−–]/g, '-');
  // A minus between two digits is not a sign: «12-50» stays what it is, unreadable.
  if (/\d\s*-\s*\d/.test(text)) return typeDraft(draft, draft.text, rule);
  const toggled = text.includes('-') ? text.replace('-', '').trim() : `-${text}`;
  // A pasted figure stays a pasted one: ± does not answer the question of its two readings.
  return typeDraft(draft, toggled, rule, { pasted: draft.pasted });
}

/** The same text under another rule (€ ↔ %): what it reads as may change, who wrote it does not. */
export function rereadDraft(draft: NumberDraft, rule: NumberRule): NumberDraft {
  // Refused cells are not in the text: only something new written there ends the refusal.
  if (draft.reading.status === 'invalid' && draft.reading.reason === 'cells') return draft;
  return { ...typeDraft(draft, draft.text, rule, { pasted: draft.pasted }), edited: draft.edited };
}

/** The draft of a field whose rule changes under it: a figure of the app is written again, the user's text is read again. */
export const adoptRule = (draft: NumberDraft, rule: NumberRule): NumberDraft => (draft.edited ? rereadDraft(draft, rule) : seedDraft(draft.origin, rule));

/** What a save sends: the original figure when its text is untouched, otherwise the reading. */
export function submitValue(draft: NumberDraft): NumberReading {
  if (draft.reading.status !== 'value') return draft.reading;
  return draft.origin !== null && draft.text === draft.originText ? { status: 'value', value: draft.origin } : draft.reading;
}

/** The figure of a draft that can be read NOW; null when empty or unreadable (a summary prints «—»). */
export function readableValue(draft: NumberDraft): number | null {
  const reading = submitValue(draft);
  return reading.status === 'value' ? reading.value : null;
}

/** The figure a PREVIEW computes with while one writes: the last one that could be read, null for an empty field (§ 4.5). */
export const previewValue = (draft: NumberDraft): number | null => (isEmptyDraft(draft) ? null : (readableValue(draft) ?? draft.lastValid));

/** Where empty means 0, leaving the field writes the 0 it is worth (§ 4.3). */
export const zeroWhenEmpty = (draft: NumberDraft, rule: NumberRule): NumberDraft => (isEmptyDraft(draft) ? typeDraft(draft, '0', rule) : draft);

export const isEmptyDraft = (draft: NumberDraft) => draft.reading.status === 'empty';
export const isUnreadable = (draft: NumberDraft) => draft.reading.status === 'invalid';
export const isAmbiguous = (draft: NumberDraft) => draft.reading.status === 'invalid' && draft.reading.reason === 'ambiguous';

/** The text of a field nobody is writing in: the figure grouped, or what could not be read as it is. */
export function restingText(draft: NumberDraft, rule: NumberRule): string {
  const value = readableValue(draft);
  return value === null ? draft.text : groupedText(value, rule);
}

/** The text a field opens with when it takes the focus. */
export function editingText(draft: NumberDraft, rule: NumberRule): string {
  const value = readableValue(draft);
  return value === null ? draft.text : plainText(value, rule);
}

/**
 * Whether an input brings back a figure that had been pasted: undo and redo return to ANY earlier paste, not
 * only the last, and «1,234» is as ambiguous as it was then (D-VI6).
 */
export const restoresPaste = (inputType: string, text: string, pasted: ReadonlySet<string>): boolean =>
  inputType.startsWith('history') && pasted.has(text);

export interface ReadingChoice {
  /** The text the choice writes. */
  text: string;
  value: number;
  /** «1,234» or «1.234». */
  label: string;
}

/** The two readings of an ambiguous figure, to choose from under the field (D-VI3, D-VI6). */
export function readingChoices(draft: NumberDraft, rule: NumberRule): ReadingChoice[] {
  if (!isAmbiguous(draft)) return [];
  const parts = unwrap(draft.text.replace(CELL_END, '').replace(ANY_SPACE, ' ').replace(/[−–]/g, '-').trim());
  if (!parts) return [];
  const sign = parts.negative ? '-' : '';
  const [decimal, thousands] = bothReadings(parts.digits, parts.negative);
  return [
    { text: `${sign}${parts.digits.replace('.', ',')}`, value: decimal, label: `${sign}${parts.digits.replace('.', ',')}` },
    { text: String(thousands), value: thousands, label: groupedText(thousands, rule) },
  ];
}

// ─── A field over a number a screen already holds ─────────────────────────────

/**
 * What the user wrote over a figure that lives as a NUMBER (a target, a plan's weight), with the number the screen
 * took from it. The text stays on screen while the number is still that one; once the app writes another (a formula,
 * «Parti da», «Usa»), the field shows the app's figure and the old text blocks nothing.
 */
export interface TypedFigure {
  draft: NumberDraft;
  applied: number | undefined;
}

export const shownDraft = (typed: TypedFigure | undefined, value: number | undefined, rule: NumberRule): NumberDraft =>
  typed && Object.is(typed.applied, value) ? typed.draft : seedDraft(value, rule);

/** What a sum to 100 may miss, in ten-thousandths of a point: 0,01, for three thirds typed to two decimals. */
const SUM_TOLERANCE = 100;
/** Counted in whole ten-thousandths, the precision of a row: in binary 100 − 99,99 is more than 0,01. */
export const isWholeSum = (total: number): boolean => Math.abs(Math.round(total * 10_000) - 1_000_000) <= SUM_TOLERANCE;

// ─── The words ────────────────────────────────────────────────────────────────

const DECIMALS_IN_WORDS: Record<number, string> = {
  0: 'Scrivi un numero intero',
  1: 'Al massimo un decimale',
  2: 'Al massimo due decimali',
  4: 'Al massimo quattro decimali',
  8: 'Al massimo otto decimali',
};

export function describeNumberProblem(reason: NumberProblem, rule: NumberRule): string {
  switch (reason) {
    case 'unreadable':
      return 'Non riesco a leggere la cifra. Scrivila come 1234,50';
    case 'cells':
      return 'Hai incollato più celle. Copiane una sola';
    case 'unit':
      return { '€': 'Qui serve un importo in euro', '%': 'Qui serve una percentuale', none: 'Qui serve un numero senza unità' }[unitOf(rule) ?? 'none'];
    case 'ambiguous':
      return 'La cifra ha due letture possibili. Scegli quella giusta';
    case 'decimals':
      return DECIMALS_IN_WORDS[decimalsOf(rule)] ?? `Al massimo ${decimalsOf(rule)} decimali`;
    case 'precision':
      return 'Troppe cifre: togli qualche decimale';
    case 'negative':
      return 'Non può essere negativo';
  }
}

/** Why a draft cannot be read, in words; null when it can. */
export const problemText = (draft: NumberDraft, rule: NumberRule): string | null =>
  draft.reading.status === 'invalid' ? describeNumberProblem(draft.reading.reason, rule) : null;

// ─── The check of a form ──────────────────────────────────────────────────────

export interface NumberLimits {
  /** The message of an empty field; without it an empty field is allowed. */
  required?: string;
  /** The figure must be above zero. */
  positive?: string;
  /** The figure cannot be below zero (a seeded one: a typed one is refused by the reading). */
  nonnegative?: string;
  /** The least and the most the figure can be. */
  min?: { value: number; message: string };
  max?: { value: number; message: string };
}

/**
 * Why a draft cannot be saved, in the form's words; null when it can. What the user wrote is read under the rule
 * of NOW, not the one it was typed under: «1.000 €» is no nominal of a bond that has become a USD one.
 */
export function draftProblem(draft: NumberDraft, rule: NumberRule, limits: NumberLimits = {}): string | null {
  const reading = submitValue(draft.edited ? rereadDraft(draft, rule) : draft);
  if (reading.status === 'empty') return limits.required ?? null;
  if (reading.status === 'invalid') return describeNumberProblem(reading.reason, rule);
  if (limits.positive && reading.value <= 0) return limits.positive;
  if (limits.nonnegative && reading.value < 0) return limits.nonnegative;
  if (limits.min && reading.value < limits.min.value) return limits.min.message;
  if (limits.max && reading.value > limits.max.value) return limits.max.message;
  return null;
}
