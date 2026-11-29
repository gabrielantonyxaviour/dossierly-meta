import { z } from "zod";
import { ENTITY_KINDS } from "../registry/pages";

export const recordId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const entityHint = z.object({ kind: z.enum(ENTITY_KINDS).optional(), id: recordId.optional() });
export type EntityHint = z.infer<typeof entityHint>;
export const object = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const aliases: Record<string, string> = { document: "letter", letters: "letter", "letter.detail": "letter",
  deadlines: "deadline" };

export function normaliseHints(tool: string, raw: unknown): unknown {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const a = object(raw);
  if (tool === "app_guide") return { topic: a.topic };
  if (tool === "count_deadline") return { document_id: a.document_id, route: a.route, done: a.done,
    inbox: a.inbox, date: a.date };
  if (tool === "start_walkthrough") return { id: a.id, document_id: a.document_id };
  const page = typeof a.page === "string" && Object.hasOwn(aliases, a.page) ? aliases[a.page] : a.page;
  const source = a.entity ?? a.document_id ?? a.deadline_id ?? a.id ?? a.ref;
  const obj = object(source);
  const inferred = a.document_id ? "document" : a.deadline_id ? "deadline" : undefined;
  const kind = obj.kind ?? obj.type ?? a.kind ?? a.type ?? inferred;
  const entity = source === undefined ? undefined : typeof source === "string" ? { kind, id: source }
    : typeof source === "object" && source !== null && !Array.isArray(source) ? { kind, id: obj.id } : source;
  return tool === "point_at" ? { target: a.target, entity }
    : { page, tab: typeof a.tab === "string" ? a.tab.toLowerCase() : a.tab, entity };
}
