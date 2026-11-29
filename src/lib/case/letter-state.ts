import { isIncomingLetter } from "../residence/letters";
import type { CaseSnapshot } from "./types";

type State = "needs_delivery" | "counted" | "no_rule" | "letter_date_rule" | "not_a_letter";

export function letterDeadlineState(snap: CaseSnapshot, documentId: string): { state: State; deadlineId?: string } {
  const doc = snap.documents.find(d => d.id === documentId);
  if (!doc || !isIncomingLetter(doc)) return { state: "not_a_letter" };
  const counted = snap.deadlines.find(d => d.triggeredBy === documentId);
  if (counted) return { state: "counted", deadlineId: counted.id };
  const rule = doc.extractedFields.authorityFamily === "tax" ? doc.taxEvidence?.deadline : doc.deadlineEvidence;
  if (rule?.period && rule.from === "delivery") return { state: "needs_delivery" };
  return { state: rule?.from === "letter_date" ? "letter_date_rule" : "no_rule" };
}
