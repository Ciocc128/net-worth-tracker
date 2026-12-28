/**
 * Waits for EVERY operation, then throws the first error. `Promise.all` gives the error back at once and leaves the others
 * running: a clean-up that follows would delete the rows while one of them can still write (REN15b, review of PR #412).
 */
export async function waitForAll<T extends readonly unknown[]>(operations: { [K in keyof T]: Promise<T[K]> }): Promise<T> {
  const results = await Promise.allSettled(operations as readonly Promise<unknown>[]);
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
  return results.map((result) => (result as PromiseFulfilledResult<unknown>).value) as unknown as T;
}
