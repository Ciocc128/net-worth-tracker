/**
 * The reading of a typed figure (doc/specs/virgola-importi.md § 3, 4.1, 6.1). The table is the spec's own,
 * worked out by hand from the shapes of § 3; every figure is invented.
 */
import { describe, expect, it } from 'vitest';

import {
  EMPTY_DRAFT,
  EURO,
  adoptRule,
  amountRule,
  describeNumberProblem,
  draftProblem,
  editingText,
  groupedText,
  isAmbiguous,
  plainText,
  previewValue,
  priceRule,
  readNumber,
  readableValue,
  readingChoices,
  refuseCells,
  rereadDraft,
  restingText,
  restoresPaste,
  seedDraft,
  submitValue,
  toggleSign,
  typeDraft,
  zeroWhenEmpty,
  type NumberRule,
} from '@/lib/utils/numberInput';

const PRECISE: NumberRule = { kind: 'precise' };
const PERCENT: NumberRule = { kind: 'percent', min: 0, max: 100 };
const TARGET: NumberRule = { kind: 'percent', min: 0 };
const INTEGER: NumberRule = { kind: 'integer' };
const SIGNED: NumberRule = { kind: 'euro', signed: true };

/** The value, or the word for what it is not. */
const read = (text: string, rule: NumberRule, pasted = false) => {
  const reading = readNumber(text, rule, { pasted });
  return reading.status === 'value' ? reading.value : reading.status === 'empty' ? 'empty' : reading.reason;
};

describe('readNumber', () => {
  it.each<[string, number | string, number | string]>([
    ['1234,50', 1234.5, 1234.5],
    ['1.234,50', 1234.5, 1234.5],
    ['1,234.50', 1234.5, 1234.5],
    ['1234.50', 1234.5, 1234.5],
    ['1 234,50', 1234.5, 1234.5],
    ['1 234,50 €', 1234.5, 'unit'],
    ['€ 1.234,50', 1234.5, 'unit'],
    ['1.234', 1234, 'ambiguous'],
    ['1,234', 'decimals', 1.234],
    ['1.234.567', 1234567, 1234567],
    ['1.234.567,8', 1234567.8, 1234567.8],
    ['0.125', 'decimals', 0.125],
    ['1234.567', 'decimals', 1234.567],
    ['1,234.567', 'decimals', 1234.567],
    ['1.2345', 'decimals', 1.2345],
    ['0,00000001', 'decimals', 0.00000001],
    ['99999999,12345678', 'decimals', 99999999.12345678],
    ['100000000000,00000001', 'decimals', 'precision'],
    ['1234567890123', 'unreadable', 'unreadable'],
    ['12,5', 12.5, 12.5],
    ['12.5', 12.5, 12.5],
    [',5', 0.5, 0.5],
    ['5,', 5, 5],
    ['5.', 5, 5],
    ['0', 0, 0],
    ['0,00', 0, 0],
    ['-0', 0, 0],
    ['', 'empty', 'empty'],
    ['   ', 'empty', 'empty'],
    ['12,50\t30,00', 'cells', 'cells'],
    ['1\n50', 'cells', 'cells'],
    ['1\r\n500', 'cells', 'cells'],
    ['50\n\n', 'cells', 'cells'],
    ['\t50', 'cells', 'cells'],
    ['1234,50\n', 1234.5, 1234.5],
    ['1234,50\r\n', 1234.5, 1234.5],
  ])('%j: euro %s, precise %s', (text, euro, precise) => {
    expect(read(text, EURO)).toBe(euro);
    expect(read(text, PRECISE)).toBe(precise);
  });

  it.each(['1.234.56', '1.23.456', '12,5,0', '1,234,567', '1 50', '1  234', '1e5', 'abc', '(50,00)', '-', '€', '€ 10 €', '10 € 5', '- -5'])(
    'never guesses at %j',
    (text) => {
      expect(read(text, EURO)).toBe('unreadable');
      expect(read(text, PRECISE)).toBe('unreadable');
    },
  );

  it('asks about a PASTED «1,234» only where both readings hold (D-VI6)', () => {
    expect(read('1,234', PRECISE, true)).toBe('ambiguous');
    expect(read('1,234', TARGET, true)).toBe('ambiguous');
    expect(read('1,234', EURO, true)).toBe('decimals');
    // 12.500% is beyond the field's 100: only 12,5 is left.
    expect(read('12,500', PERCENT, true)).toBe(12.5);
    expect(read('0,125', PRECISE, true)).toBe(0.125);
    expect(read('1,2345', PRECISE, true)).toBe(1.2345);
    expect(read('1234,567', PRECISE, true)).toBe(1234.567);
  });

  it('takes one sign, on either side of the unit, where the field admits it', () => {
    for (const text of ['-50,00', '50,00-', '−50,00 €', '-€ 50,00', '€ -50,00', '50- €']) {
      expect(read(text, SIGNED)).toBe(-50);
      expect(read(text, EURO)).toBe('negative');
    }
    expect(read('-50-', SIGNED)).toBe('unreadable');
    // A bank's narrow no-break space (§ 6.3, case 2).
    expect(read('2\u202f500,50- €', SIGNED)).toBe(-2500.5);
  });

  it('refuses a unit that is not the field’s', () => {
    expect(read('26%', EURO)).toBe('unit');
    expect(read('10 $', EURO)).toBe('unit');
    expect(read('50 €', PERCENT)).toBe('unit');
    expect(read('10%', { kind: 'precise', signed: true })).toBe('unit');
    expect(read('1.000 €', INTEGER)).toBe('unit');
    expect(read('85,1234 €', { kind: 'precise', unit: '€' })).toBe(85.1234);
    expect(read('85 EUR', EURO)).toBe(85);
  });

  it('reads whole numbers and percentages by their own decimals', () => {
    expect(read('10.000', INTEGER)).toBe(10000);
    expect(read('1,5', INTEGER)).toBe('decimals');
    expect(read('12,5 %', PERCENT)).toBe(12.5);
    expect(read('1.234', TARGET)).toBe('ambiguous');
    expect(read('33,3333', TARGET)).toBe(33.3333);
    expect(read('33,33333', TARGET)).toBe('decimals');
  });

  it('follows «1.234,50» key by key: four figures, the fourth a thousand times the third', () => {
    const keys = ['1', '1.', '1.2', '1.23', '1.234', '1.234,', '1.234,5', '1.234,50'];
    expect(keys.map((text) => read(text, EURO))).toEqual([1, 1, 1.2, 1.23, 1234, 'unreadable', 1234.5, 1234.5]);
    expect(read('1.234', PRECISE)).toBe('ambiguous');
  });
});

describe('the text of a figure', () => {
  it('groups at rest and never while editing', () => {
    expect(groupedText(1234.5, EURO)).toBe('1.234,50');
    expect(plainText(1234.5, EURO)).toBe('1234,50');
    expect(groupedText(1234, EURO)).toBe('1.234');
    expect(groupedText(-0.001, EURO)).toBe('0');
    expect(plainText(1e-8, PRECISE)).toBe('0,00000001');
    expect(groupedText(97.3872612345, PRECISE)).toBe('97,38726123');
  });

  it('reads back what it writes', () => {
    const cases: [number, NumberRule][] = [
      [12345.6, EURO], [0.05, EURO], [999999999999.99, EURO], [-300.5, SIGNED], [1.234, PRECISE], [1234, PRECISE],
      [97.38726123, PRECISE], [0.00000001, PRECISE], [33.3333, TARGET], [1234, TARGET], [50000, INTEGER],
    ];
    for (const [value, rule] of cases) {
      expect(read(plainText(value, rule), rule)).toBe(value);
      // At rest «1.234» in a quantity is the one text a person would be asked about: the field never reads it back.
      if (value !== 1234) expect(read(groupedText(value, rule), rule)).toBe(value);
    }
  });
});

describe('the draft of a field', () => {
  const price = seedDraft(97.3872612345, PRECISE);

  it('sends the original figure while its text is untouched', () => {
    expect(price).toMatchObject({ text: '97,38726123', edited: false, lastValid: 97.3872612345 });
    expect(submitValue(price)).toEqual({ status: 'value', value: 97.3872612345 });
    const back = typeDraft(typeDraft(price, '97', PRECISE), '97,38726123', PRECISE);
    expect(submitValue(back)).toEqual({ status: 'value', value: 97.3872612345 });
    expect(submitValue(typeDraft(price, '97,38', PRECISE))).toEqual({ status: 'value', value: 97.38 });
  });

  it('keeps the last figure for the previews only', () => {
    const broken = typeDraft(price, '97,3x', PRECISE);
    expect(broken).toMatchObject({ lastValid: 97.3872612345, edited: true });
    expect(readableValue(broken)).toBeNull();
    expect(submitValue(broken)).toEqual({ status: 'invalid', reason: 'unreadable' });
  });

  it('blocks after several cells, with the text as it was', () => {
    const refused = refuseCells(seedDraft(2, EURO));
    expect(refused.text).toBe('2');
    expect(submitValue(refused)).toEqual({ status: 'invalid', reason: 'cells' });
    expect(submitValue(typeDraft(refused, '2', EURO))).toEqual({ status: 'value', value: 2 });
  });

  it('asks even when the pasted text is the one on screen', () => {
    // 1,234 quote on screen; «1,234» pasted over it from an English sheet may be 1.234 of them.
    const pasted = typeDraft(seedDraft(1.234, PRECISE), '1,234', PRECISE, { pasted: true });
    expect(submitValue(pasted)).toEqual({ status: 'invalid', reason: 'ambiguous' });
    expect(readingChoices(pasted, PRECISE)).toEqual([
      { text: '1,234', value: 1.234, label: '1,234' },
      { text: '1234', value: 1234, label: '1.234' },
    ]);
    for (const choice of readingChoices(pasted, PRECISE)) {
      expect(readableValue(typeDraft(pasted, choice.text, PRECISE))).toBe(choice.value);
    }
  });

  it('offers the same two readings for a typed «1.234»', () => {
    expect(readingChoices(typeDraft(EMPTY_DRAFT, '1.234', PRECISE), PRECISE).map((choice) => choice.value)).toEqual([1.234, 1234]);
    expect(readingChoices(seedDraft(5, PRECISE), PRECISE)).toEqual([]);
  });

  it('changes the sign, and prepares it on an empty field', () => {
    const minus = toggleSign(EMPTY_DRAFT, SIGNED);
    expect(minus).toMatchObject({ text: '-', edited: true });
    expect(readableValue(typeDraft(minus, '-300,50', SIGNED))).toBe(-300.5);
    expect(readableValue(toggleSign(seedDraft(-250, SIGNED), SIGNED))).toBe(250);
    // The question of a pasted «1,234» is not answered by the sign.
    const pasted = typeDraft(EMPTY_DRAFT, '1,234', { kind: 'precise', signed: true }, { pasted: true });
    expect(isAmbiguous(toggleSign(pasted, { kind: 'precise', signed: true }))).toBe(true);
  });

  it('takes off a sign, never a minus between two digits', () => {
    // «12-50» used to become 1250.
    const typed = typeDraft(EMPTY_DRAFT, '12-50', SIGNED);
    expect(toggleSign(typed, SIGNED)).toMatchObject({ text: '12-50', reading: { status: 'invalid' } });
  });

  it('knows any earlier paste again after an undo, not only the last', () => {
    const pasted = new Set(['1,234', '2,345']);
    expect(restoresPaste('historyUndo', '1,234', pasted)).toBe(true);
    expect(restoresPaste('historyRedo', '2,345', pasted)).toBe(true);
    expect(restoresPaste('historyUndo', '1,2', pasted)).toBe(false);
    expect(restoresPaste('insertText', '1,234', pasted)).toBe(false);
  });

  it('keeps refused cells refused when the unit changes', () => {
    const cells = refuseCells(seedDraft(20, EURO));
    expect(submitValue(rereadDraft(cells, PERCENT))).toEqual({ status: 'invalid', reason: 'cells' });
    expect(readableValue(typeDraft(cells, '30', PERCENT))).toBe(30);
  });

  it('reads the same text again under another unit', () => {
    const euro = typeDraft(EMPTY_DRAFT, '50 €', EURO);
    expect(submitValue(rereadDraft(euro, PERCENT))).toEqual({ status: 'invalid', reason: 'unit' });
  });

  it('shows the figure grouped at rest and plain on entry, and an unreadable text as it is', () => {
    const typed = typeDraft(EMPTY_DRAFT, '1.234,5', EURO);
    expect(restingText(typed, EURO)).toBe('1.234,50');
    expect(editingText(typed, EURO)).toBe('1234,50');
    expect(restingText(typeDraft(EMPTY_DRAFT, '12x', EURO), EURO)).toBe('12x');
  });

  it('stops a form with the reason, in the field’s words', () => {
    const limits = { required: 'Serve', positive: 'Sopra lo zero' };
    expect(draftProblem(EMPTY_DRAFT, EURO, limits)).toBe('Serve');
    expect(draftProblem(EMPTY_DRAFT, EURO)).toBeNull();
    expect(draftProblem(typeDraft(EMPTY_DRAFT, '0', EURO), EURO, limits)).toBe('Sopra lo zero');
    expect(draftProblem(typeDraft(EMPTY_DRAFT, '1,5,0', EURO), EURO)).toBe('Non riesco a leggere la cifra. Scrivila come 1234,50');
    expect(describeNumberProblem('decimals', EURO)).toBe('Al massimo due decimali');
    expect(describeNumberProblem('decimals', INTEGER)).toBe('Scrivi un numero intero');
    expect(describeNumberProblem('unit', PRECISE)).toBe('Qui serve un numero senza unità');
  });
});

describe('the rules of a price and of an amount', () => {
  it('carry «€» only where the money is euro, and «%» on a bond quote', () => {
    expect(read('1.234,50 €', priceRule('EUR'))).toBe(1234.5);
    expect(read('1.234,50 €', priceRule('USD'))).toBe('unit');
    expect(read('97,38%', priceRule('EUR', true))).toBe(97.38);
    expect(read('97,38 €', priceRule('EUR', true))).toBe('unit');
    expect(read('50 €', amountRule(undefined))).toBe(50);
    expect(read('50 €', amountRule('USD'))).toBe('unit');
  });

  it('are the same object at every call, so an effect can depend on them', () => {
    expect(priceRule('EUR')).toBe(priceRule('eur'));
    expect(priceRule('USD', true)).toBe(priceRule('EUR', true));
    expect(amountRule('USD')).toBe(amountRule('CHF'));
  });
});

describe('adoptRule', () => {
  it('reads again what the user wrote: «1.234» is an amount, but two possible counts', () => {
    const written = typeDraft(EMPTY_DRAFT, '1.234', EURO);
    expect(readableValue(written)).toBe(1234);
    expect(isAmbiguous(adoptRule(written, PRECISE))).toBe(true);
  });

  it('writes again a figure of the app, at full precision', () => {
    const adopted = adoptRule(seedDraft(12.345678, EURO), PRECISE);
    expect(adopted.text).toBe('12,345678');
    expect(adopted.edited).toBe(false);
    expect(readableValue(adoptRule(seedDraft(12.345678, PRECISE), EURO))).toBe(12.345678);
  });
});

describe('previewValue and zeroWhenEmpty', () => {
  it('keeps the last figure while the text cannot be read, and none when it is emptied', () => {
    const ten = typeDraft(EMPTY_DRAFT, '10', PRECISE);
    expect(previewValue(typeDraft(ten, '10,5x', PRECISE))).toBe(10);
    expect(previewValue(typeDraft(ten, '', PRECISE))).toBeNull();
  });

  it('writes the 0 an empty field is worth, and nothing over a text that cannot be read', () => {
    expect(readableValue(zeroWhenEmpty(EMPTY_DRAFT, EURO))).toBe(0);
    const unreadable = typeDraft(EMPTY_DRAFT, '1,5,0', EURO);
    expect(zeroWhenEmpty(unreadable, EURO)).toBe(unreadable);
  });
});

describe('the limits of a field', () => {
  it('names the least and the most, included', () => {
    const limits = { min: { value: 1, message: 'troppo poco' }, max: { value: 10, message: 'troppo' } };
    const check = (value: number) => draftProblem(seedDraft(value, PRECISE), PRECISE, limits);
    expect([0.5, 1, 10, 10.5].map(check)).toEqual(['troppo poco', null, null, 'troppo']);
    expect(draftProblem(EMPTY_DRAFT, PRECISE, limits)).toBeNull();
  });
});

describe('a figure read again under another rule (Codex review of VI2)', () => {
  const written = (text: string, rule: NumberRule, pasted = false) => typeDraft(EMPTY_DRAFT, text, rule, { pasted });

  it('remembers a paste the first rule refused for another reason', () => {
    const balance = written('1,234', EURO, true);
    expect(submitValue(balance)).toEqual({ status: 'invalid', reason: 'decimals' });
    expect(submitValue(adoptRule(balance, PRECISE))).toEqual({ status: 'invalid', reason: 'ambiguous' });
    // Back and forth, or with a sign on the way, it is still the same paste.
    expect(isAmbiguous(adoptRule(adoptRule(adoptRule(balance, PRECISE), EURO), PRECISE))).toBe(true);
    expect(isAmbiguous(adoptRule(toggleSign(balance, SIGNED), { kind: 'precise', signed: true }))).toBe(true);
  });

  it('asks nothing of a figure that was typed, or chosen after the paste', () => {
    expect(submitValue(adoptRule(written('1,234', EURO), PRECISE))).toEqual({ status: 'value', value: 1.234 });
    const chosen = typeDraft(written('1,234', PRECISE, true), '1,234', PRECISE);
    expect(submitValue(adoptRule(chosen, PRECISE))).toEqual({ status: 'value', value: 1.234 });
  });

  it('refuses a save under the rule of now, not the one the text was typed under', () => {
    expect(draftProblem(written('1.000 €', EURO), amountRule('USD'))).toBe('Qui serve un numero senza unità');
    expect(draftProblem(written('1,234', EURO, true), PRECISE)).toBe('La cifra ha due letture possibili. Scegli quella giusta');
    expect(draftProblem(written('1.000 €', EURO), EURO)).toBeNull();
    // A figure of the app is not a text to read: it stays the figure it is.
    expect(draftProblem(seedDraft(0.123456789, PRECISE), EURO)).toBeNull();
  });
});

describe('a rule with fixed resting decimals (correlations)', () => {
  const rule = { kind: 'precise', signed: true, shown: 2 } as const;

  it('shows two decimals and keeps the figure whole', () => {
    const draft = seedDraft(-0.256789, rule);
    expect(draft.text).toBe('-0,26');
    expect(readableValue(draft)).toBe(-0.256789);
    expect(seedDraft(0.3, rule).text).toBe('0,30');
  });
});
