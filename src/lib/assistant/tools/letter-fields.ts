import type { CaseDocument } from "../../case/types";
import { modelText } from "../model-data";
import type { ReadToolCtx } from "./types";

/** An extracted field is untrusted prose. Only a structured printed date gains document-date provenance. */
export function letterFields(doc: CaseDocument, ctx: ReadToolCtx): Record<string, string> {
  const source = { kind: "document" as const, id: doc.id };
  return Object.fromEntries(Object.entries(doc.extractedFields).flatMap(([k, v]) => {
    if (typeof v !== "string") return [];
    const field = modelText(v, ctx.masker);
    ctx.ledger.addAmountsIn(field);
    ctx.ledger.addArticleNumbers(field);
    if (k === "dateOnLetter") return [[k, ctx.ledger.tagDate(field, source)]];
    ctx.ledger.addFreeText(field, source);
    return [[modelText(k, ctx.masker), field]];
  }));
}
