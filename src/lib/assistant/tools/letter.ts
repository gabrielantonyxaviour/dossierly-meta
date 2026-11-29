import { z } from "zod";
import { authorityForLetter } from "../../legal/authority";
import { savedLetterDrafts } from "../../case/letter-drafts";
import { sourceLetter } from "../../case/source-letter";
import { TURN } from "../limits";
import { fit } from "./fit";
import { itemTitle } from "./item";
import { toolError, type ToolCtx, type ToolOutcome } from "./types";

export const letterArgs = z.object({ document_id: z.string().min(1).max(64) });
const EXAMPLE = { document_id: "doc_abc123" };

/** One incoming letter of this case: who wrote it, what it asks, its stored rule and counted deadline. Never the file. */
export function getLetter(raw: unknown, ctx: ToolCtx): ToolOutcome {
  const parsed = letterArgs.safeParse(raw);
  if (!parsed.success) return { content: toolError("Pass the letter's document_id from the case summary.", EXAMPLE), stage: null };
  const { snapshot, ledger } = ctx;
  let doc;
  try {
    doc = sourceLetter(snapshot, parsed.data.document_id);
  } catch {
    doc = null;
  }
  if (!doc || doc.extractedFields.triggeredBy) {
    return { content: toolError("not_in_case: that is not an incoming letter of this case. Use a letter id from the case summary.", EXAMPLE), stage: "stage.reading_letter" };
  }
  const f = doc.extractedFields;
  const dated = /^\d{4}-\d{2}-\d{2}$/.test(f.dateOnLetter ?? "") ? f.dateOnLetter : undefined;
  const from = f.office || f.sender || undefined;
  const family = authorityForLetter(f.authorityFamily, from, f.legalBasis);
  const deadline = snapshot.deadlines.find((d) => d.triggeredBy === doc.id) ?? null;
  const tasks = snapshot.tasks.filter((t) => t.letterId === doc.id).map((t) => ({ id: t.id, title: t.title, status: t.status }));
  const drafts = savedLetterDrafts(snapshot.documents, doc.id).map((d) => ({ kind: d.kind, title: d.title, language: d.language }));
  const asks = doc.taxEvidence?.asks.length ? doc.taxEvidence.asks : (f.requested ?? "").split(/;\s*/).filter(Boolean);

  if (dated) ledger.addDate(dated, { kind: "document", id: doc.id });
  if (deadline) ledger.addDate(deadline.dueDate, { kind: "deadline", id: deadline.id });
  const view = {
    id: doc.id, title: doc.title, from: from ?? null, dated: f.dateOnLetter ?? null, reference: f.caseNumber ?? null,
    summary: f.summary ?? null, asks, legalBasis: f.legalBasis ?? null, deadlineQuote: f.deadlineQuote ?? null,
    authorityFamily: family, letterType: f.letterType ?? "other",
    deadline: deadline && { id: deadline.id, title: deadline.title, dueDate: deadline.dueDate, status: deadline.status, rule: deadline.computation.rule },
    tasks, savedDrafts: drafts,
    note: deadline ? undefined : "No deadline has been counted for this letter yet. Counting needs the date the letter reached the person.",
  };
  ledger.touch({ collection: "documents", id: doc.id, title: itemTitle("documents", doc as unknown as Record<string, unknown>).title });
  if (deadline) ledger.touch({ collection: "deadlines", id: deadline.id, ...itemTitle("deadlines", deadline as unknown as Record<string, unknown>) });
  for (const v of [f.legalBasis, deadline?.computation.rule, f.deadlineQuote]) if (v) ledger.addArticleNumbers(v);
  for (const v of Object.values(f)) if (typeof v === "string") ledger.addAmountsIn(v);
  ledger.letters.push({
    type: "letter", documentId: doc.id,
    ...(from ? { from: from.slice(0, 200) } : {}),
    ...(dated ? { dated } : {}),
    ...(f.caseNumber ? { reference: f.caseNumber.slice(0, 120) } : {}),
  });
  const text = ledger.tag(fit(view as Record<string, unknown>, TURN.maxToolResultBytes - 2048), { kind: "document", id: doc.id });
  return { content: ctx.masker.mask(text), stage: "stage.reading_letter" };
}
