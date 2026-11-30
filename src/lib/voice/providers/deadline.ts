import { ModelError } from "../../model/types";

// Race the operation as well as aborting its transport. A stalled upgrade or reader may ignore AbortSignal.
const attemptTimeout = () => new DOMException("Voice provider timed out", "TimeoutError");

export function deadline(ms: number, parent?: AbortSignal, timeout: () => Error = attemptTimeout) {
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
  let remaining = ms;
  let started = Date.now();
  const expire = () => stop(timeout());
  let timer = setTimeout(expire, remaining);
  let paused = false;
  if (parent?.aborted) cancel();
  else parent?.addEventListener("abort", cancel, { once: true });
  return {
    signal: controller.signal,
    race: <T>(work: Promise<T>) => Promise.race([work, stopped]),
    received: () => clearTimeout(timer),
    pause() {
      if (paused) return;
      clearTimeout(timer);
      remaining -= Date.now() - started;
      paused = true;
    },
    resume() {
      if (!paused) return;
      paused = false;
      started = Date.now();
      if (remaining <= 0) expire();
      else timer = setTimeout(expire, remaining);
    },
    close() {
      clearTimeout(timer);
      parent?.removeEventListener("abort", cancel);
      controller.abort();
    },
  };
}

export function chainDeadline(parent?: AbortSignal) {
  return deadline(90_000, parent, () => Object.assign(
    new ModelError("Voice request timed out", "provider_unavailable", 503),
    { name: "TimeoutError", failure: "timeout" },
  ));
}
export type RunClock = ReturnType<typeof deadline>;

export async function chainRun<T>(parent: AbortSignal | undefined, work: (clock: RunClock) => Promise<T>) {
  const clock = chainDeadline(parent);
  try {
    clock.signal.throwIfAborted();
    return await clock.race(work(clock));
  } finally {
    clock.close();
  }
}

export async function* chainStream<T>(
  parent: AbortSignal | undefined, open: (clock: RunClock) => AsyncGenerator<T>,
) {
  const clock = chainDeadline(parent);
  const stream = open(clock);
  try {
    for (;;) {
      clock.signal.throwIfAborted();
      const part = await clock.race(stream.next());
      if (part.done) return;
      yield part.value;
    }
  } finally {
    clock.close();
    void stream.return(undefined).catch(() => {});
  }
}
