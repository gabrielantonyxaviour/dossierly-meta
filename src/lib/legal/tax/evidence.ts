import { isDeliveryConfirmation } from "../letter-confirmation";
import { z } from "zod";
import type { CaseDocument } from "../../case/types";
import { taxDateSchema, taxDeliverySchema } from "./types";

// Rows saved before the unified Look contract called the inbox arrival date "sentDate".
export const storedDeliverySchema = z.preprocess((raw) => {
  if (raw && typeof raw === "object" && "kind" in raw && raw.kind === "electronic_unopened"
    && !("arrivalDate" in raw) && "sentDate" in raw) return { ...raw, arrivalDate: raw.sentDate };
  return raw;
}, taxDeliverySchema);

/** Inputs from the original letter/receipt. A saved due date is never substituted for evidence. */
export const taxDeadlineEvidenceSchema = z.object({
  period: z.object({ amount: z.number().int().min(1).max(1000), unit: z.enum(["days", "weeks", "months"]) }).nullable(),
  from: z.enum(["delivery", "letter_date"]).nullable(),
  quote: z.string().max(1000), fixedDate: taxDateSchema.nullable(), delivery: storedDeliverySchema.nullable(),
});

export const taxLetterEvidenceSchema = z.object({
  deadline: taxDeadlineEvidenceSchema,
  asks: z.array(z.string().max(600)).max(100),
  asksLocal: z.array(z.string().trim().max(300)).max(100).optional(),
  requestedDocumentIds: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)).max(100),
});

export type TaxDeadlineEvidence = z.infer<typeof taxDeadlineEvidenceSchema>;
export type DraftLetter = Pick<CaseDocument, "title" | "extractedFields" | "taxEvidence"> & { id?: string };

export function requestsOf(doc: DraftLetter): string[] {
  const asks = doc.taxEvidence?.asks.length ? doc.taxEvidence.asks
    : (doc.extractedFields.requested || doc.extractedFields.asks || "").split(/;\s*/);
  return asks.map((s) => s.trim()).filter((s) => s && !isDeliveryConfirmation(s));
}

/** Photos can name a document without its ID. Only match an unambiguous, exact title in that case. */
export function requestedDocuments(doc: DraftLetter, documents: CaseDocument[]) {
  const ids = new Set(doc.taxEvidence?.requestedDocumentIds);
  if (!ids.size) {
    const titles = new Set(requestsOf(doc).map((ask) => ask.toLowerCase()));
    const matches = documents.filter((d) => d.kind !== "letter" && titles.has(d.title.toLowerCase()));
    for (const d of matches) {
      if (matches.filter((m) => m.title.toLowerCase() === d.title.toLowerCase()).length === 1) ids.add(d.id);
    }
  }
  return documents.filter((d) => ids.has(d.id));
}
