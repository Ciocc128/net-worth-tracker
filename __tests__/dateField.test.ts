import { describe, expect, it } from 'vitest';
import {
  isoToItalianDate,
  isoToItalianMonth,
  isoToLocalDate,
  isWithinBounds,
  localDateToIso,
  parseItalianDate,
  parseItalianMonth,
} from '@/lib/utils/dateField';

// doc/calendario-campi-data/README.md § 5: what a desktop date field accepts and shows.
describe('parseItalianDate', () => {
  it.each([
    ['15/03/2026', '2026-03-15'],
    ['15/3/2026', '2026-03-15'],
    ['5/3/26', '2026-03-05'],
    ['15-03-2026', '2026-03-15'],
    ['15.03.2026', '2026-03-15'],
    ['15 03 2026', '2026-03-15'],
    ['15032026', '2026-03-15'],
    ['  15/03/2026  ', '2026-03-15'],
    // The ISO form: a paste, or Playwright's fill() on the field.
    ['2026-03-15', '2026-03-15'],
    ['2026-3-5', '2026-03-05'],
    // 2024 is a leap year: 29 February exists.
    ['29/02/2024', '2024-02-29'],
  ])('%s → %s', (text, iso) => {
    expect(parseItalianDate(text)).toBe(iso);
  });

  it.each([
    '', '15/03', '15/03/', '15/03/202', '31/04/2026', '29/02/2025', '00/01/2026', '15/13/2026',
    '2026-02-30', '1503202', 'oggi', '03/15/2026',
  ])('refuses %j', (text) => {
    expect(parseItalianDate(text)).toBeNull();
  });
});

describe('isoToItalianDate', () => {
  it('writes the day first', () => {
    expect(isoToItalianDate('2026-12-07')).toBe('07/12/2026');
  });
  it('is empty for no value or a partial one', () => {
    expect(isoToItalianDate('')).toBe('');
    expect(isoToItalianDate('2026-12')).toBe('');
  });
  it('round-trips with the parser', () => {
    expect(parseItalianDate(isoToItalianDate('2031-10-28'))).toBe('2031-10-28');
  });
});

describe('month mode', () => {
  it.each([
    ['03/2026', '2026-03'],
    ['3/2026', '2026-03'],
    ['3-26', '2026-03'],
    ['032026', '2026-03'],
    ['2026-03', '2026-03'],
  ])('%s → %s', (text, iso) => {
    expect(parseItalianMonth(text)).toBe(iso);
  });
  it.each(['', '13/2026', '0/2026', '2026', '03/'])('refuses %j', (text) => {
    expect(parseItalianMonth(text)).toBeNull();
  });
  it('shows mm/aaaa', () => {
    expect(isoToItalianMonth('2024-01')).toBe('01/2024');
    expect(isoToItalianMonth('')).toBe('');
  });
});

describe('isWithinBounds', () => {
  it('binds only the bounds given, inclusive', () => {
    expect(isWithinBounds('2026-03-15')).toBe(true);
    expect(isWithinBounds('2026-03-15', '2026-03-15', '2026-03-15')).toBe(true);
    expect(isWithinBounds('2026-03-14', '2026-03-15')).toBe(false);
    expect(isWithinBounds('2026-03-16', undefined, '2026-03-15')).toBe(false);
    expect(isWithinBounds('2026-02', '2026-01', '2026-03')).toBe(true);
  });
});

describe('local dates for the grid', () => {
  it('keeps the calendar day both ways, with no timezone shift', () => {
    const date = isoToLocalDate('2026-01-01')!;
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(0);
    expect(date.getDate()).toBe(1);
    expect(localDateToIso(date)).toBe('2026-01-01');
    expect(isoToLocalDate('2026-01')).toBeUndefined();
  });
});
