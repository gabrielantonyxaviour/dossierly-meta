import { z } from "zod";
import { ApiError } from "../server/http";
import { receipt } from "../legal/letter-confirmation";
import { taxDeliverySchema } from "../legal/tax/types";
import { commitRequestSchema } from "../look/types";
import type { CaseSnapshot } from "./types";

export const letterRequest = z.object({ documentId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) }).strict();

export const letterDeliverySchema = letterRequest.extend({
  delivery: commitRequestSchema.shape.delivery.unwrap().refine((value) => taxDeliverySchema.safeParse(receipt(value)).success),
});
export type LetterDelivery = z.infer<typeof letterDeliverySchema>;

export function sourceLetter(snap: Pick<CaseSnapshot, "documents">, documentId: string) {
  const doc = snap.documents.find((d) => d.id === documentId && d.kind === "letter" && !d.extractedFields.draft);
  if (!doc) throw new ApiError(404, "That letter is not in your case.", "letter_not_found");
  return doc;
}
