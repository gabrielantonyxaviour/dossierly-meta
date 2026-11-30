import type { FetchLike } from "@/lib/voice/providers/types";

/** Match the Worker runtime's receiver check before recording or responding to the request. */
export function workersLikeFetch(respond: FetchLike): FetchLike {
  return function (this: unknown, url, init) {
    if (this !== undefined && this !== globalThis) throw new TypeError("Illegal invocation");
    return respond(url, init);
  };
}
