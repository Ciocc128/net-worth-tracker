import { describe, expect, it } from 'vitest';
import { describeModelClosedGroup, describeModelOutsideNames, describeModelShowAll } from '@/lib/utils/weightOptimizerNarrative';

describe('describeModelOutsideNames', () => {
  const labels = ['AAA', 'BBB', 'CCC'];

  it('names them all while none has a row of its own', () => {
    expect(describeModelOutsideNames(labels, 0)).toBe('AAA, BBB, CCC');
  });

  it('names only the ones without a row', () => {
    expect(describeModelOutsideNames(labels, 1)).toBe('1 qui sotto, poi BBB, CCC');
    expect(describeModelOutsideNames(labels, 2)).toBe('2 qui sotto, poi CCC');
  });

  it('counts them once every one has a row', () => {
    expect(describeModelOutsideNames(labels, 3)).toBe('3 strumenti');
    expect(describeModelOutsideNames(['AAA'], 1)).toBe('1 strumento');
  });
});

it('describeModelShowAll says how many weights the model has', () => {
  expect(describeModelShowAll(16)).toBe('Mostra tutti i 16 pesi');
});

describe('describeModelClosedGroup', () => {
  it('says how many instruments the one row stands for', () => {
    expect(describeModelClosedGroup('AAA', 2)).toBe('AAA · con un altro equivalente');
    expect(describeModelClosedGroup('AAA', 6)).toBe('AAA · con altri 5 equivalenti');
  });
});
