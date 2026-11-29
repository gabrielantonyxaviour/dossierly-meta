import { z } from "zod";
import { resolveDelivery } from "../../case/letter-delivery";
import { letterDeliverySchema } from "../../case/source-letter";
import { authorityForLetter } from "../../legal/authority";
import { residenceDeliveryRequest, taxDeliveryRequest } from "../../legal/delivery-request";
import { deadlineRecord } from "../../legal/letter-confirmation";
import { electronicChannelSchema, taxDateSchema } from "../../legal/tax/types";
import { isIncomingLetter } from "../../residence/letters";
import { ApiError } from "../../server/http";
import { recordId } from "../guide/hints";
import { refuse } from "../guide/refusal";
import { findDates } from "../guards/detect";
import { modelView } from "../model-data";
import { previewBlock } from "../schema";
import { fit } from "./fit";
import type { ToolCtx, ToolOutcome } from "./types";

export const countArgs = z.object({
  document_id: recordId, route: z.enum(["hand", "awizo", "online"]), done: z.boolean().optional(),
  inbox: electronicChannelSchema.optional(), date: taxDateSchema,
});
const example = { document_id: "doc_abc123", route: "hand", date: "2026-11-10" };

export function countDeadline(raw: unknown, ctx: ToolCtx): ToolOutcome {
  const parsed = countArgs.safeParse(raw);
  if (!parsed.success) return refuse("schema", "Pass the delivery answers and an ISO calendar date.", example);
  const { document_id, route, done, inbox, date } = parsed.data;
  const doc = ctx.snapshot.documents.find(d => d.id === document_id && isIncomingLetter(d));
  if (!doc) return refuse("not_in_case");
  const { ledger } = ctx;
  const f = doc.extractedFields;
  const printed = [f.dateOnLetter, f.text, f.deadlineQuote, doc.deadlineEvidence?.quote,
    doc.deadlineEvidence?.fixedDate, doc.taxEvidence?.deadline?.quote, doc.taxEvidence?.deadline?.fixedDate];
  if (!ledger.saidByPerson(date) && !printed.some(s => s && findDates(s).some(hit => hit.iso === date)))
    return refuse("date_not_given");
  if (date > ledger.today) return refuse("date_in_future");
  const tax = authorityForLetter(f.authorityFamily, f.office || f.sender, f.legalBasis) === "tax";
  if (!tax && inbox === "e_urzad_skarbowy") return refuse("invalid_delivery");
  if ((route !== "hand" && done === undefined) || (tax && route === "online" && !inbox))
    return refuse("schema", "Ask whether it was collected or opened, and which online tax inbox.", {
      ...example, route: "online", done: false, inbox: "e_doreczenia",
    });
  const answers = { route, date, done: done ?? true, inbox: inbox ?? "e_doreczenia" as const };
  const data = letterDeliverySchema.safeParse({ documentId: doc.id,
    delivery: tax ? taxDeliveryRequest(answers) : residenceDeliveryRequest(answers) });
  if (!data.success) return refuse("invalid_delivery");
  let result;
  try {
    result = resolveDelivery(doc, data.data.delivery, ledger.today);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return refuse(error.code === "no_deadline_rule" ? "no_deadline_rule" : "invalid_delivery");
  }
  const { dueDate, startDate, rule, steps, citations } = deadlineRecord(doc.id, result.computed).deadline;
  const article = citations[0];
  const block = previewBlock.parse({ type: "deadline_preview", documentId: doc.id, dueDate, startDate,
    rule, steps: steps.slice(0, 8), saved: false,
    ...(article ? { article: { label: article.label, url: article.url } } : {}) });
  ledger.previews.push(block);
  ledger.addArticleNumbers(rule);
  const tag = (s: string) => ledger.tagDate(s, { kind: "engine", id: doc.id });
  return { stage: "stage.counting", content: fit(modelView({ saved: false, dueDate: tag(dueDate),
    startDate: tag(startDate), rule, steps: block.steps, citations,
    already_counted: ctx.snapshot.deadlines.some(d => d.triggeredBy === doc.id) }, ctx.masker)) };
}
