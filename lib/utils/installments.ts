/** The instalments typed one by one (D-VI8): their split and their sum, in whole cents. Pure. */

const cents = (euro: number) => Math.round(euro * 100);

/** `total` over `count` instalments, the rest on the last: 100 in 3 is 33,33 · 33,33 · 33,34. */
export function splitIntoInstallments(total: number, count: number): number[] {
  const each = Math.floor(cents(total) / count);
  return Array.from({ length: count }, (_, i) => (i < count - 1 ? each : cents(total) - each * (count - 1)) / 100);
}

/** The sum with no floating-point crumbs: 0,10 + 0,20 is 0,30. */
export function sumInstallments(amounts: readonly number[]): number {
  return amounts.reduce((sum, amount) => sum + cents(amount), 0) / 100;
}

export const installmentsMatch = (amounts: readonly number[], total: number) => cents(sumInstallments(amounts)) === cents(total);
