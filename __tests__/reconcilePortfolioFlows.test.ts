import { expect, it } from 'vitest';
import type { Expense } from '@/types/expenses';
import { resolveRowLegs, reconcileInterval } from '@/lib/utils/reconcilePortfolioFlows';

const row = (id: string, amount: number, extra: Partial<Expense> = {}) => ({
  id, userId: 'owner', amount, currency: 'EUR', type: 'variable', linkedCashAssetId: 'a',
  date: new Date('2026-03-10T12:00Z'), ...extra,
} as Expense);

it('REN1.3 preserves both transfer sides and accounts for residuals separately', () => {
  const move = row('t', 400, { type: 'transfer', transferCashAssetId: 'b' });
  const legs = resolveRowLegs([move, move], [], new Set(['a', 'b']));
  // A loses 400 and B gains 400. Each applied leg explains its own change in full.
  expect(reconcileInterval(new Map([['a', -40000], ['b', 40000]]), legs)).toEqual([
    { account: 'a', applied: -40000, residual: 0 }, { account: 'b', applied: 40000, residual: 0 },
  ]);
});

it('B05 rejects unapplied sides before rounding and keeps month precision', () => {
  const legs = resolveRowLegs([
    row('a', -100), row('b', -50, { balancePending: true }),
    row('c', 400, { type: 'transfer', transferCashAssetId: 'b', settlementSkipped: ['a'] }),
    row('d', -10, { feeOfTradeId: 'trade' }), row('e', -20, { expectedFrom: '2026-03' }),
  ], [], new Set(['a', 'b']));
  // A = −100 −20, B = +400. The skipped source, pending 50 and informational fee move nothing.
  expect(legs.map(l => [l.account, l.cents, l.time]).sort()).toEqual([
    ['a', -10000, '2026-03-10'], ['a', -2000, '2026-03'], ['b', 40000, '2026-03-10'],
  ]);
});

it('rounds daily groups once, preserving identities and signs', () => {
  const legs = resolveRowLegs([row('a', -0.004), row('b', -0.004)], [], new Set(['a']));
  // −0.008 rounds to −1 cent. Rounding each row would lose it.
  expect(legs).toMatchObject([{ cents: -1, ids: ['a', 'b'] }]);
});
