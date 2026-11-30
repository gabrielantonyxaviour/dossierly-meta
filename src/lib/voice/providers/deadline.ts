// Race the operation as well as aborting its transport. A stalled upgrade or reader may ignore AbortSignal.
export function deadline(ms: number, parent?: AbortSignal) {
  const controller = new AbortController();
  let reject!: (reason: unknown) => void;
  const stopped = new Promise<never>((_, fail) => { reject = fail; });
  // A parent may already be cancelled before the caller enters race().
  void stopped.catch(() => {});
  const stop = (reason: unknown) => {
    reject(reason);
    controller.abort(reason);
  };
  const cancel = () => stop(parent?.reason ?? new DOMException("Cancelled", "AbortError"));
  const timer = setTimeout(() => stop(new DOMException("Voice provider timed out", "TimeoutError")), ms);
  if (parent?.aborted) cancel();
  else parent?.addEventListener("abort", cancel, { once: true });
  return {
    signal: controller.signal,
    race: <T>(work: Promise<T>) => Promise.race([work, stopped]),
    received: () => clearTimeout(timer),
    close() {
      clearTimeout(timer);
      parent?.removeEventListener("abort", cancel);
      controller.abort();
    },
  };
}
