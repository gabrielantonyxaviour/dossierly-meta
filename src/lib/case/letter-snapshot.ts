import { issuingFamily } from "../legal/authority";
import type { CaseDocument, Deadline } from "./types";

/** Enrich old letter rows on read. A manual date with no statutory calculation has no engine. */
export function letterSnapshot(documents: CaseDocument[], deadlines: Deadline[]) {
  const letters = documents.map((doc) => {
    if (doc.kind !== "letter" || doc.extractedFields.draft) return doc;
    const f = doc.extractedFields;
    const authorityFamily = f.authorityFamily ?? issuingFamily(undefined, f.office || f.sender, f.legalBasis);
    return { ...doc, extractedFields: { ...f, authorityFamily, letterType: f.letterType ?? "other" as const } };
  });
  const families = new Map(letters.map((doc) => [doc.id, doc.extractedFields.authorityFamily]));
  const dated = deadlines.map((d) => {
    if (d.engine) return d;
    const family = d.triggeredBy && families.get(d.triggeredBy);
    const rule = d.computation.rule ?? "";
    if (family === "tax" || /ordynacja podatkowa/i.test(rule)) return { ...d, engine: "ordynacja" as const };
    if (/\bKPA\b/i.test(rule)) return { ...d, engine: "kpa" as const };
    return d;
  });
  return { documents: letters, deadlines: dated };
}
