import type { ContentOrigin, Provider } from "../config";
import { ModelError } from "./types";

export type { ContentOrigin };

/** Anything that is not exactly "demo" or "eval" is real user content. A missing origin fails closed. */
export function normaliseOrigin(origin: unknown): ContentOrigin {
  return origin === "demo" || origin === "eval" ? origin : "user";
}

export const BLOCKED_MESSAGE = "This feature is not available for your account yet.";

/** True when a call with this origin may go to this provider. */
export function providerAllowed(provider: Provider, origin: unknown): boolean {
  return provider !== "meta" || normaliseOrigin(origin) !== "user";
}

/** Throws ModelError code "provider_blocked" (HTTP 403) before any network request when the call is not allowed. */
export function assertProviderAllowed(provider: Provider, origin: unknown): void {
  if (!providerAllowed(provider, origin)) throw new ModelError(BLOCKED_MESSAGE, "provider_blocked", 403);
}
