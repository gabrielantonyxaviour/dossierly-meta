import type { CaseSnapshot } from "../../case/types";
import { warsawToday } from "../../case/next-step";
import { POSTING_STEPS } from "./articles";
import { buildCoverLetter, SEND_STEPS } from "./reply";

import { requestedDocuments, type DraftLetter } from "./evidence";
import { taxDateSchema } from "./types";

export function taxDraft(doc: DraftLetter, snap: CaseSnapshot) {
  const fields = doc.extractedFields;
  const office = fields.office || "[nazwa urzędu skarbowego]";
  const requested = requestedDocuments(doc, snap.documents);
  const cover = buildCoverLetter({
    office, caseReference: fields.caseNumber || null, letterDate: taxDateSchema.safeParse(fields.dateOnLetter).data ?? null,
    letterTypePl: null, years: [], names: snap.profile.fullName ? [snap.profile.fullName] : [],
    address: "", city: snap.profile.city ?? "", today: warsawToday(), channel: "post", replyToRequest: true,
    enclosures: requested.filter((d) => d.status === "have").map((d) => ({ title: d.title })),
  });
  const sendSteps = [
    SEND_STEPS.e_urzad.title, ...SEND_STEPS.e_urzad.steps, SEND_STEPS.e_urzad.proof,
    "For e-Doręczenia, address the submission to the issuing office and attach the Polish reply and enclosures.",
    SEND_STEPS.post.title, ...SEND_STEPS.post.steps, SEND_STEPS.post.proof, ...POSTING_STEPS,
  ];
  return { authority: "tax" as const, letterTitle: doc.title, sendSteps,
    drafts: [{ kind: "reply" as const, title: "Reply to the office", to: office, subject: cover.subject,
      body: cover.pl, language: "pl" as const }] };
}
