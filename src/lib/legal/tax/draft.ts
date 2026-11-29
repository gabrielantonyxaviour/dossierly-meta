import { letterDeadlineTitle } from "../../case/letter-title";
import { isDocumentRequest } from "./requests";
import type { CaseSnapshot } from "../../case/types";
import { warsawToday } from "../../case/next-step";
import { POSTING_STEPS } from "./articles";
import { buildCoverLetter, SEND_STEPS } from "./reply";

import { requestedDocuments, requestsOf, type DraftLetter } from "./evidence";
import { taxDateSchema } from "./types";

function enclosureAsks(doc: DraftLetter, snap: CaseSnapshot) {
  const local = doc.taxEvidence?.asksLocal?.filter(Boolean);
  if (local?.length) return local;
  const stored = (doc.extractedFields.asksLocal ?? "").split(/;\s*/).map((s) => s.trim()).filter(Boolean);
  if (stored.length) return stored;
  // Older Look scans kept the Polish wording on the corresponding letter task.
  const prefix = "As written in the letter: ";
  const asks = requestsOf(doc);
  if (!asks.length) return requestedDocuments(doc, snap.documents).map((d) => d.title);
  return asks.map((ask) => {
    const task = snap.tasks.find((t) => doc.id && t.letterId === doc.id && t.origin === "letter"
      && t.title === ask && t.detail.startsWith(prefix));
    return task?.detail.slice(prefix.length).trim() || ask;
  });
}

export function taxDraft(doc: DraftLetter, snap: CaseSnapshot) {
  const fields = doc.extractedFields;
  const office = fields.office || "[nazwa urzędu skarbowego]";
  const asks = enclosureAsks(doc, snap);
  const actions = asks.filter((ask) => !isDocumentRequest(ask));
  const documents = asks.filter(isDocumentRequest);
  const title = letterDeadlineTitle({ subject: doc.title, ask: requestsOf(doc)[0] ?? asks[0],
    sender: fields.office || fields.sender || "the tax office" });
  const cover = buildCoverLetter({
    office, caseReference: fields.caseNumber || null, letterDate: taxDateSchema.safeParse(fields.dateOnLetter).data ?? null,
    letterTypePl: null, years: [], names: snap.profile.fullName ? [snap.profile.fullName] : [],
    address: "", city: snap.profile.city ?? "", today: warsawToday(), channel: "post", replyToRequest: true,
    actions: actions.slice(0, 100).map((ask) => ask.slice(0, 600)),
    enclosures: documents.slice(0, 100).map((title) => ({ title: title.slice(0, 300) })),
  });
  const sendSteps = [
    SEND_STEPS.e_urzad.title, ...SEND_STEPS.e_urzad.steps, SEND_STEPS.e_urzad.proof,
    "For e-Doręczenia, address the submission to the issuing office and attach the Polish reply and enclosures.",
    SEND_STEPS.post.title, ...SEND_STEPS.post.steps, SEND_STEPS.post.proof, ...POSTING_STEPS,
  ];
  return { authority: "tax" as const, letterTitle: doc.title, sendSteps,
    drafts: [{ kind: "reply" as const, title, to: office, subject: cover.subject,
      body: cover.pl, language: "pl" as const }] };
}
