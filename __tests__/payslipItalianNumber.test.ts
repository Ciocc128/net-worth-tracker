import { describe, expect, it } from 'vitest';
import { parseItalianAmount, toCents } from '@/lib/payslips/italianNumber';

describe('parseItalianAmount', () => {
  // Reference values by hand: the dot groups thousands, the comma starts the decimals.
  const cases: [string, number | null][] = [
    ['2.500,00', 2500],
    ['-100,00', -100],
    ['83,3333', 83.3333],
    ['0,00', 0],
    ['1.234.567,89', 1234567.89],
    ['17,143', 17.143],
    ['  229,75 ', 229.75],
    ['2500', null], // no decimals: not an amount
    ['2,500.00', null], // English grouping
    ['12.34,00', null], // a group of two digits
    ['', null],
    ['abc', null],
  ];
  it.each(cases)('%s → %s', (input, expected) => {
    expect(parseItalianAmount(input)).toBe(expected);
  });

  it('never returns NaN', () => {
    for (const [input] of cases) expect(Number.isNaN(parseItalianAmount(input))).toBe(false);
  });
});

describe('toCents', () => {
  it('rounds to whole cents', () => {
    // 229.75 × 100 = 22975.000000000004 in floating point: the round brings it back to 22975.
    expect(toCents(229.75)).toBe(22975);
    expect(toCents(-100)).toBe(-10000);
    expect(toCents(0.1 + 0.2)).toBe(30);
  });
});
