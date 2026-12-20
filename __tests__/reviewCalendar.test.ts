/**
 * RC2 — the review's cadence (doc/ribilanciamento-2027/revisione-trimestrale.md § 5.9, criterion 12, D-RC14).
 * Weekdays and holidays worked out by hand on the calendar; never copied from the code's output.
 */
import { describe, expect, it } from 'vitest';
import {
  easterSunday,
  isItalianBusinessDay,
  isItalianHoliday,
  reviewDueDate,
  reviewedPeriodOf,
  reviewMonthName,
  reviewPeriodOf,
  reviewStatus,
} from '@/lib/utils/reviewCalendar';

describe('the Italian calendar', () => {
  it('knows Easter and Easter Monday', () => {
    // Easter 2027 is Sunday 28 March, so Pasquetta is Monday 29 March.
    expect(easterSunday(2027)).toBe('2027-03-28');
    expect(isItalianHoliday('2027-03-29')).toBe(true);
    expect(isItalianHoliday('2027-03-30')).toBe(false);
  });

  it('a weekend and a national holiday are not business days', () => {
    expect(isItalianBusinessDay('2027-01-01')).toBe(false); // Capodanno (a Friday)
    expect(isItalianBusinessDay('2027-01-02')).toBe(false); // Saturday
    expect(isItalianBusinessDay('2027-01-04')).toBe(true); // Monday
    expect(isItalianBusinessDay('2027-12-08')).toBe(false); // Immacolata
  });
});

describe('periods and due dates', () => {
  it('cuts calendar periods for the four cadences', () => {
    expect(reviewPeriodOf('2027-05-10', 'month')).toEqual({ every: 'month', start: '2027-05-01', end: '2027-05-31', key: '2027-05' });
    expect(reviewPeriodOf('2027-05-10', 'quarter')).toEqual({ every: 'quarter', start: '2027-04-01', end: '2027-06-30', key: '2027-Q2' });
    expect(reviewPeriodOf('2027-05-10', 'semester')).toEqual({ every: 'semester', start: '2027-01-01', end: '2027-06-30', key: '2027-S1' });
    expect(reviewPeriodOf('2027-05-10', 'year')).toEqual({ every: 'year', start: '2027-01-01', end: '2027-12-31', key: '2027' });
    expect(reviewPeriodOf('2028-02-10', 'month').end).toBe('2028-02-29'); // leap year
  });

  it('the due date is the last business day: a Sunday 31 goes back to Friday 29', () => {
    // 31 March 2030 is a Sunday → Friday 29 March.
    expect(reviewDueDate(reviewPeriodOf('2030-03-15', 'quarter'))).toBe('2030-03-29');
    // 31 March 2027 is a Wednesday.
    expect(reviewDueDate(reviewPeriodOf('2027-03-15', 'quarter'))).toBe('2027-03-31');
  });

  it('Pasquetta on 31 March moves the due date to the Friday before', () => {
    // Easter 2059 is Sunday 30 March: Monday 31 is Pasquetta, 29–30 a weekend → Friday 28 March.
    expect(easterSunday(2059)).toBe('2059-03-30');
    expect(reviewDueDate(reviewPeriodOf('2059-02-01', 'quarter'))).toBe('2059-03-28');
  });

  it('names the month a period ends in', () => {
    expect(reviewMonthName(reviewPeriodOf('2027-05-10', 'quarter'))).toBe('giugno');
    expect(reviewMonthName(reviewPeriodOf('2027-05-10', 'year'))).toBe('dicembre');
  });
});

describe('reviewStatus — criterion 12', () => {
  it('quarterly: on 10 May the next review is the end of June', () => {
    const status = reviewStatus('2027-05-10', 'quarter', null);
    expect(status).toMatchObject({ state: 'notDue', dueDate: '2027-06-30' });
    expect(status.period.key).toBe('2027-Q2');
  });

  it('quarterly: on 31 March without a confirmed review, the March review is due', () => {
    expect(reviewStatus('2027-03-31', 'quarter', null)).toMatchObject({ state: 'due', dueDate: '2027-03-31', period: { key: '2027-Q1' } });
    // The day before the due date it is not due yet.
    expect(reviewStatus('2027-03-30', 'quarter', null)).toMatchObject({ state: 'notDue', dueDate: '2027-03-31' });
  });

  it('quarterly: still due on 15 April (15 days of grace), passed to June on 16 April', () => {
    expect(reviewStatus('2027-04-15', 'quarter', null)).toMatchObject({ state: 'due', period: { key: '2027-Q1' } });
    expect(reviewStatus('2027-04-16', 'quarter', null)).toMatchObject({ state: 'notDue', period: { key: '2027-Q2' }, dueDate: '2027-06-30' });
  });

  it('a confirmed review closes its period, and a late one counts for the past period only', () => {
    expect(reviewStatus('2027-03-31', 'quarter', '2027-03-31')).toMatchObject({ state: 'notDue', period: { key: '2027-Q2' } });
    expect(reviewStatus('2027-04-02', 'quarter', '2027-04-02')).toMatchObject({ state: 'notDue', period: { key: '2027-Q2' } });
    // A review on 5 April is the March one: on 30 June the June review is due.
    expect(reviewedPeriodOf('2027-04-05', 'quarter').key).toBe('2027-Q1');
    expect(reviewStatus('2027-06-30', 'quarter', '2027-04-05')).toMatchObject({ state: 'due', period: { key: '2027-Q2' } });
    // A review in mid-May is the June one (dated inside the period).
    expect(reviewStatus('2027-06-30', 'quarter', '2027-05-20')).toMatchObject({ state: 'notDue', period: { key: '2027-Q3' }, dueDate: '2027-09-30' });
  });

  it('yearly: on 10 May the review is the end of December', () => {
    // 31 December 2027 is a Friday.
    expect(reviewStatus('2027-05-10', 'year', null)).toMatchObject({ state: 'notDue', dueDate: '2027-12-31' });
  });

  it('monthly: 31 January (a Sunday) is due from Friday 29; on 8 February, without, it passes to the end of February', () => {
    expect(reviewStatus('2027-01-31', 'month', null)).toMatchObject({ state: 'due', dueDate: '2027-01-29' });
    expect(reviewStatus('2027-02-07', 'month', null)).toMatchObject({ state: 'due', period: { key: '2027-01' } });
    // 28 February 2027 is a Sunday → Friday 26.
    expect(reviewStatus('2027-02-08', 'month', null)).toMatchObject({ state: 'notDue', period: { key: '2027-02' }, dueDate: '2027-02-26' });
  });

  it('semester: due at the end of June', () => {
    expect(reviewStatus('2027-06-30', 'semester', '2026-12-31')).toMatchObject({ state: 'due', period: { key: '2027-S1' } });
  });
});
