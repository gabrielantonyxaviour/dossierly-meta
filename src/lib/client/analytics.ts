/* Product events for the self-hosted Umami at analytics.larinova.com: names and tiny labels only, never personal data. */
export type EventName =
  | "signed_up" | "signed_in" | "trial_started" | "checkout_opened" | "case_created"
  | "document_uploaded" | "assistant_message" | "voice_call_started" | "support_started";

type Umami = { track?: (name: string, data?: Record<string, string | number | boolean>) => void };

export function track(name: EventName, data?: Record<string, string | number | boolean>): void {
  try {
    (globalThis as { umami?: Umami }).umami?.track?.(name, data);
  } catch {
    /* Analytics must never break the app. */
  }
}
