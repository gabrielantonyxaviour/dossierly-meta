/* App events Mila's walkthrough listens for: a tap on a delivery control, a saved count. Fired by the screens. */
import { getActivePerson } from "@/lib/client/person";

export type AssistEventDetail = Record<string, unknown> | undefined;
export type AssistEventRecord = {
  name: string; detail: AssistEventDetail; at: number; place?: string; person?: string;
};

const EVENT = "dossierly:assist";
let last: AssistEventRecord | null = null;
const log: AssistEventRecord[] = [];

/** Fire on every tap of a guided control (also when the same value is picked again) and after a save. */
export function assistEvent(name: string, detail?: AssistEventDetail) {
  const rec = { name, detail, at: Date.now(), person: getActivePerson(),
    place: typeof location === "undefined" ? undefined : location.pathname + location.search };
  last = rec;
  log.push(rec);
  if (log.length > 50) log.shift();
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent<AssistEventRecord>(EVENT, { detail: rec }));
}

export function onAssistEvent(fn: (e: AssistEventRecord) => void): () => void {
  const on = (e: Event) => fn((e as CustomEvent<AssistEventRecord>).detail);
  window.addEventListener(EVENT, on);
  return () => window.removeEventListener(EVENT, on);
}

export const lastAssistEvent = () => last;
/** Events at or after `since` (ms), oldest first. */
export const assistEventsSince = (since: number) => log.filter((e) => e.at >= since);

/** Match a simple event name or its qualified name, such as saved:confirm_delivery. */
export function eventMatches(pattern: string, e: AssistEventRecord): boolean {
  const [name, kind] = pattern.split(":");
  if (e.name !== name) return false;
  return kind === undefined || (e.detail as { kind?: string } | undefined)?.kind === kind;
}
