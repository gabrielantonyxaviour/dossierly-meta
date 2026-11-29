import { z } from "zod";
import { authorityForLetter } from "../../legal/authority";
import { requestsOf } from "../../legal/tax/evidence";
import { savedLetterDrafts } from "../../case/letter-drafts";
import { sourceLetter } from "../../case/source-letter";
import { modelText, modelView } from "../model-data";
import { fit } from "./fit";
import { letterFields } from "./letter-fields";
import { toolError, type ReadToolCtx, type ToolOutcome } from "./types";

export const letterArgs = z.object({ document_id: z.string().min(1).max(64) });
const EXAMPLE = { document_id: "doc_abc123" };

export function getLetter(raw: unknown, ctx: ReadToolCtx): ToolOutcome {
  const parsed = letterArgs.safeParse(raw);
  if (!parsed.success) {
    return { content: toolError("Pass the letter's document_id from the case summary.", EXAMPLE), stage: null };
  }
  const { snapshot, ledger, masker } = ctx;
  let doc;
  try {
    doc = sourceLetter(snapshot, parsed.data.document_id);
  } catch {
    doc = null;
  }
  const stage = "stage.reading_letter";
  if (!doc || doc.extractedFields.triggeredBy) {
    return {
      refusal: "not_in_case",
      content: toolError("not_in_case: that is not an incoming letter of this case. Use a letter id from the summary.",
        EXAMPLE), stage,
    };
  }
  const fields = doc.extractedFields;
  const safe = letterFields(doc, ctx);
  const from = fields.sender || fields.office || fields.fromEmail;
  const reference = fields.caseNumber || fields.referenceNumber || fields.reference;
  const dated = fields.dateOnLetter;
  const family = authorityForLetter(fields.authorityFamily, fields.office || from, fields.legalBasis);
  const linked = snapshot.deadlines.filter(d => d.triggeredBy === doc.id);
  const deadline = linked.find(d => d.status === "open") ?? linked[0];
  const tasks = snapshot.tasks.filter(t => t.letterId === doc.id)
    .map(t => ({ id: t.id, title: t.title, status: t.status }));
  const drafts = savedLetterDrafts(snapshot.documents, doc.id)
    .map(d => ({ kind: d.kind, title: d.title, language: d.language }));
  const asks = requestsOf(doc).map(s => modelText(s, masker));
  for (const ask of asks) {
    ledger.addFreeText(ask, { kind: "document", id: doc.id });
    ledger.addArticleNumbers(ask);
    ledger.addAmountsIn(ask);
  }

  ledger.touch({ collection: "documents", id: doc.id, title: doc.title });
  if (deadline) {
    ledger.touch({ collection: "deadlines", id: deadline.id, title: deadline.title, date: deadline.dueDate });
    if (deadline.computation.rule) ledger.addArticleNumbers(modelText(deadline.computation.rule, masker));
  }
  ledger.letters.push({
    type: "letter", documentId: doc.id,
    ...(from ? { from: from.slice(0, 200) } : {}),
    ...(dated && /^\d{4}-\d{2}-\d{2}$/.test(dated) ? { dated } : {}),
    ...(reference ? { reference: reference.slice(0, 120) } : {}),
  });
  const view = {
    id: doc.id, title: modelText(doc.title, masker), from: from ? modelText(from, masker) : null,
    dated: safe.dateOnLetter ?? null, reference: reference ? modelText(reference, masker) : null,
    summary: safe.summary ?? null, asks, legalBasis: safe.legalBasis ?? null, deadlineQuote: safe.deadlineQuote ?? null,
    authorityFamily: family, letterType: safe.letterType ?? "other",
    deadline: deadline ? {
      id: deadline.id, title: modelText(deadline.title, masker),
      dueDate: ledger.tagDate(deadline.dueDate, { kind: "deadline", id: deadline.id }), status: deadline.status,
      rule: deadline.computation.rule && modelText(deadline.computation.rule, masker),
    } : null,
    tasks: modelView(tasks, masker), savedDrafts: modelView(drafts, masker),
    note: deadline ? undefined : "No deadline has been counted for this letter yet.",
  };
  return { content: fit(view), stage, selected: { kind: "document", id: doc.id } };
}
