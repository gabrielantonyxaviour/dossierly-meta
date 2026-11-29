import { z } from "zod";
import { CaseClientError } from "./client";
import type { CaseSnapshot } from "./types";

export const letterRequest = z.object({ documentId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) }).strict();

export function sourceLetter(snap: CaseSnapshot, documentId: string) {
  const doc = snap.documents.find((d) => d.id === documentId && d.kind === "letter" && !d.extractedFields.draft);
  if (!doc) throw new CaseClientError(404, "That letter is not in your case.", "letter_not_found");
  return doc;
}
