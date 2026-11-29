import { z } from "zod";
import { COLLECTIONS, type CaseDocument, type CaseSnapshot, type Collection } from "../../case/types";
import { warsawDate, warsawTime } from "../../case/warsaw";
import { requestsOf } from "../../legal/tax/evidence";
import { modelText, modelView } from "../model-data";
import { fit } from "./fit";
import { letterFields } from "./letter-fields";
import { toolError, type ReadToolCtx, type ToolOutcome } from "./types";

export const caseItemArgs = z.object({ collection: z.enum(COLLECTIONS), id: z.string().min(1).max(64) });
const EXAMPLE = { collection: "deadlines", id: "ddl_abc123" };

export function findItem(snapshot: CaseSnapshot, collection: Collection, id: string): Record<string, unknown> | null {
  const rows = snapshot[collection] as unknown as Array<Record<string, unknown>>;
  return rows.find(r => r.id === id) ?? null;
}

export function getCaseItem(raw: unknown, ctx: ReadToolCtx): ToolOutcome {
  const parsed = caseItemArgs.safeParse(raw);
  if (!parsed.success) {
    return { content: toolError(`Pass a collection (${COLLECTIONS.join(", ")}) and an id.`, EXAMPLE), stage: null };
  }
  const { collection, id } = parsed.data;
  const item = findItem(ctx.snapshot, collection, id);
  const stage = "stage.reading_case";
  if (!item) {
    return { refusal: "not_in_case",
      content: toolError("not_in_case: there is no such item in this case. Use an id from the case summary.",
      EXAMPLE), stage };
  }
  const { masker, ledger } = ctx;
  const hidden = new Set(["fileKey", "createdAt", "readAt", "reminders", "computation",
    "taxEvidence", "deadlineEvidence", "extractedFields"]);
  const view = modelView(Object.fromEntries(Object.entries(item).filter(([k]) => !hidden.has(k))), masker);
  const rawTitle = String(item.title ?? item.summary ?? item.id);
  const title = rawTitle.slice(0, 200);
  let date: string | undefined;
  if (collection === "documents") {
    const doc = item as unknown as CaseDocument;
    view.extractedFields = letterFields(doc, ctx);
    view.asks = requestsOf(doc).map(s => modelText(s, masker, 600));
  } else if (collection === "deadlines") {
    const deadline = ctx.snapshot.deadlines.find(d => d.id === id)!;
    date = deadline.dueDate;
    view.dueDate = ledger.tagDate(date, { kind: "deadline", id });
    const { rule, steps, legalRefUrl } = modelView(deadline.computation, masker);
    Object.assign(view, { rule, steps, legalRefUrl });
    if (rule) ledger.addArticleNumbers(rule);
  } else if ((collection === "appointments" || collection === "events") && typeof item.at === "string") {
    date = warsawDate(item.at);
    const day = ledger.tagDate(date, { kind: collection === "events" ? "event" : "appointment", id });
    view.at = `${day} ${warsawTime(item.at)}`;
  }
  ledger.touch({ collection, id, title, ...(date ? { date } : {}) });
  const kind = collection === "documents" ? "document" : collection === "deadlines" ? "deadline" : undefined;
  return { content: fit(view), stage, ...(kind ? { selected: { kind, id } } : {}) };
}
