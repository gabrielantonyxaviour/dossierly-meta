import type { CaseDocument } from "./types";

export type Draft = {
  kind: "reply" | "institution";
  title: string;
  to: string;
  subject: string;
  body: string;
  language: "pl" | "en";
};

export const DRAFT_TITLES = { reply: "Reply to the office", institution: "Request to the dean’s office" } as const;

export function savedDraftKind(doc: CaseDocument, letterId: string): Draft["kind"] | null {
  const f = doc.extractedFields;
  if (doc.source !== "agent" || doc.kind !== "letter" || f.triggeredBy !== letterId || !f.draft?.trim()) return null;
  if (f.draftKind === "reply" || f.draftKind === "institution") return f.draftKind;
  return doc.title === DRAFT_TITLES.institution ? "institution" : "reply";
}

export function savedLetterDrafts(documents: CaseDocument[], letterId: string): Draft[] {
  return documents.flatMap((doc): Draft[] => {
    const f = doc.extractedFields;
    const kind = savedDraftKind(doc, letterId);
    if (!kind) return [];
    return [{
      kind,
      title: doc.title,
      to: f.to ?? "",
      subject: f.subject ?? "",
      body: f.draft,
      language: f.language === "en" ? "en" : "pl",
    }];
  });
}
