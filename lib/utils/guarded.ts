/**
 * try/catch/finally as a function: the React Compiler skips a component that holds a
 * `try` with a finalizer or a `throw` inside it, so the handlers of components call this.
 */
export async function guarded(
  task: () => Promise<void>,
  onError: (error: unknown) => void,
  onFinally?: () => void,
): Promise<void> {
  try {
    await task();
  } catch (e) {
    onError(e);
  } finally {
    onFinally?.();
  }
}
