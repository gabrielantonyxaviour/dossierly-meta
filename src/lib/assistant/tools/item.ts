import { z } from "zod";
import { COLLECTIONS, type CaseDocument, type CaseSnapshot, type Collection } from "../../case/types";
import { warsawDate } from "../../case/warsaw";
import { TURN } from "../limits";
import type { DateSource } from "../ledger";
import { fit } from "./fit";
import { toolError, type ToolCtx, type ToolOutcome } from "./types";

export const caseItemArgs = z.object({ collection: z.enum(COLLECTIONS), id: z.string().min(1).max(64) });
const EXAMPLE = { collection: "deadlines", id: "ddl_abc123" };

const clip = (s: string, n = 400) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** The title and (when dated) the day a case item is shown with. */
export function itemTitle(collection: Collection, item: Record<string, unknown>): { title: string; date?: string } {
  const title = String(item.title ?? item.summary ?? item.id);
  const day = collection === "deadlines" ? item.dueDate : collection === "appointments" || collection === "events"
    ? (typeof item.at === "string" ? warsawDate(item.at) : undefined) : undefined;
  return { title: clip(title, 200), ...(typeof day === "string" ? { date: day } : {}) };
}

export const sourceOf = (collection: Collection, id: string): DateSource => ({
  kind: collection === "deadlines" ? "deadline" : collection === "documents" ? "document"
    : collection === "appointments" ? "appointment" : "event", id,
});

/** What the model may read of an item: never the file key, never created or read timestamps. */
export function itemView(collection: Collection, item: Record<string, unknown>): Record<string, unknown> {
  const drop = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
  switch (collection) {
    case "documents": {
      const d = item as unknown as CaseDocument;
      return {
        ...drop(item, ["fileKey", "createdAt", "readAt", "taxEvidence", "deadlineEvidence", "extractedFields"]),
        extractedFields: Object.fromEntries(Object.entries(d.extractedFields).flatMap(([k, v]) => (typeof v === "string" ? [[k, clip(v, 600)]] : []))),
        ...(d.taxEvidence ? { asks: d.taxEvidence.asks } : {}),
      };
    }
    case "deadlines": {
      const c = item.computation as { rule: string | null; steps: string[]; legalRefUrl: string | null } | undefined;
      return { ...drop(item, ["createdAt", "reminders", "computation"]), rule: c?.rule ?? null, steps: c?.steps ?? [], legalRefUrl: c?.legalRefUrl ?? null };
    }
    default:
      return drop(item, ["createdAt"]);
  }
}

export function findItem(snapshot: CaseSnapshot, collection: Collection, id: string): Record<string, unknown> | null {
  const rows = snapshot[collection] as unknown as Array<Record<string, unknown>>;
  return rows.find((r) => r.id === id) ?? null;
}

export function getCaseItem(raw: unknown, ctx: ToolCtx): ToolOutcome {
  const parsed = caseItemArgs.safeParse(raw);
  if (!parsed.success) return { content: toolError(`Pass a collection (${COLLECTIONS.join(", ")}) and an id.`, EXAMPLE), stage: null };
  const { collection, id } = parsed.data;
  const item = findItem(ctx.snapshot, collection, id);
  if (!item) return { content: toolError("not_in_case: there is no such item in this case. Use an id from the case summary.", EXAMPLE), stage: "stage.reading_case" };
  const { title, date } = itemTitle(collection, item);
  ctx.ledger.touch({ collection, id, title, ...(date ? { date } : {}) });
  const view = itemView(collection, item);
  const source = sourceOf(collection, id);
  if (collection === "deadlines" && typeof item.dueDate === "string") ctx.ledger.addDate(item.dueDate, source);
  for (const v of Object.values((view.extractedFields ?? {}) as Record<string, string>)) { ctx.ledger.addAmountsIn(v); ctx.ledger.addArticleNumbers(v); }
  if (typeof view.rule === "string") ctx.ledger.addArticleNumbers(view.rule);
  const text = ctx.ledger.tag(fit(view, TURN.maxToolResultBytes - 2048), source);
  return { content: ctx.masker.mask(text), stage: "stage.reading_case" };
}
