/** The typed figures of FIRE and its simulations (doc/specs/virgola-importi.md § 4.3, § 6.2). */
import { describe, expect, it } from 'vitest';

import {
  PLAN_SWR,
  PLAN_SWR_LIMITS,
  SIMULATIONS,
  SIMULATIONS_LIMITS,
  canReadRun,
  figureOr,
  flowAmountRule,
} from '@/lib/utils/fireFigures';
import { EMPTY_DRAFT, draftProblem, readableValue, typeDraft } from '@/lib/utils/numberInput';

const simulations = (text: string) => typeDraft(EMPTY_DRAFT, text, SIMULATIONS);

describe('simulations (D-VI7: no silent clamp)', () => {
  it('refuses 60.000 with the range, and stops the run', () => {
    expect(draftProblem(simulations('60.000'), SIMULATIONS, SIMULATIONS_LIMITS)).toBe('Scrivi un numero da 1.000 a 50.000');
    expect(canReadRun([{ draft: simulations('60.000'), rule: SIMULATIONS, limits: SIMULATIONS_LIMITS }])).toBe(false);
  });

  it('lets 10.000 run, and an empty field falls to its default', () => {
    expect(canReadRun([{ draft: simulations('10.000'), rule: SIMULATIONS, limits: SIMULATIONS_LIMITS }])).toBe(true);
    expect(canReadRun([{ draft: EMPTY_DRAFT, rule: SIMULATIONS, limits: SIMULATIONS_LIMITS }])).toBe(true);
    expect(figureOr(EMPTY_DRAFT, 10_000)).toBe(10_000);
  });
});

describe('plan SWR', () => {
  const swr = (text: string) => typeDraft(EMPTY_DRAFT, text, PLAN_SWR);

  it('reads the comma', () => {
    expect(readableValue(swr('3,5'))).toBe(3.5);
  });

  it('refuses zero and more than 100', () => {
    for (const text of ['0', '101']) expect(draftProblem(swr(text), PLAN_SWR, PLAN_SWR_LIMITS), text).toBe('Serve un valore sopra 0 e fino a 100.');
  });
});

describe('dated flows', () => {
  it('takes a negative amount only on an expense', () => {
    expect(readableValue(typeDraft(EMPTY_DRAFT, '-1200,50', flowAmountRule('expense')))).toBe(-1200.5);
    expect(readableValue(typeDraft(EMPTY_DRAFT, '-1200,50', flowAmountRule('income')))).toBeNull();
  });
});
