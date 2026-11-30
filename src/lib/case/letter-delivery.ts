import { storedLetterRule } from "../legal/letter-evidence";
import { requestsOf } from "../legal/tax/evidence";
import { letterDeadlineTitle } from "./letter-title";
import { authorityForLetter } from "../legal/authority";
import { DeadlineInputError } from "../legal/deadlines";
import { deadlineRecord, isDeliveryConfirmation, receipt } from "../legal/letter-confirmation";
import { computeAuthorityDeadline } from "../legal/letter-deadline";
import { ApiError } from "../server/http";
import { sourceLetter, type LetterDelivery } from "./source-letter";
import type { CaseStore } from "./store";
import { warsawToday } from "./warsaw";

export function resolveDelivery(
  doc: ReturnType<typeof sourceLetter>, delivery: LetterDelivery["delivery"], today: string,
) {
  const fields = doc.extractedFields;
  const family = authorityForLetter(fields.authorityFamily, fields.office || fields.sender, fields.legalBasis);
  if (family !== "tax" && "channel" in delivery && delivery.channel === "e_urzad_skarbowy") {
    throw new ApiError(400, "e-Urząd Skarbowy delivery applies only to tax letters.", "invalid_delivery");
  }
  const rule = doc.taxEvidence?.deadline ?? doc.deadlineEvidence ?? storedLetterRule(fields, doc.title);
  const letterDate = fields.dateOnLetter || null;
  const received = receipt(delivery);
  const start = rule?.from === "letter_date" && letterDate ? { kind: "letter_date" as const, date: letterDate }
    : rule?.from === "delivery" ? received : null;
  let computed;
  try {
    computed = rule && computeAuthorityDeadline(family, {
      ...rule, start, letterDate, legalBasis: fields.legalBasis, today,
    });
  } catch (e) {
    if (!(e instanceof DeadlineInputError)) throw e;
    // The receipt was already validated. The unusable date or period came from the letter.
  }
  if (!computed || !rule) throw new ApiError(400, "The letter has no usable deadline rule.", "no_deadline_rule");

  return { family, rule, computed };
}

/** Called inside the case transaction, including lookup, so concurrent corrections update one deadline. */
export function recordDelivery(store: CaseStore, { documentId, delivery }: LetterDelivery) {
  const row = store.get("documents", documentId);
  const doc = sourceLetter({ documents: row ? [row] : [] }, documentId);
  const { family, rule, computed } = resolveDelivery(doc, delivery, warsawToday());
  const fields = doc.extractedFields;
  const received = receipt(delivery);
  const existing = store.list("deadlines").find((d) => d.triggeredBy === documentId);
  const id = existing?.id ?? (doc.source === "scan" && /^doc_lk_[A-Za-z0-9]{8,40}$/.test(documentId)
    ? documentId.replace(/^doc_/, "ddl_") : `ddl_${crypto.randomUUID()}`);
  const { computation, deadline } = deadlineRecord(id, computed);
  const update = { dueDate: deadline.dueDate, computation, engine: family === "tax" ? "ordynacja" : "kpa" };
  if (existing) store.patch("deadlines", id, update);
  else {
    const title = letterDeadlineTitle({ subject: fields.subject || doc.title, ask: requestsOf(doc)[0],
      sender: fields.office || fields.sender });
    store.create("deadlines", { id, ...update, title, triggeredBy: documentId });
  }

  const evidence = { ...rule, delivery: received };
  store.patch("documents", documentId, doc.taxEvidence || family === "tax"
    ? { taxEvidence: { asks: [], requestedDocumentIds: [], ...doc.taxEvidence, deadline: evidence } }
    : { deadlineEvidence: evidence });
  for (const task of store.list("tasks")) {
    if (task.letterId === documentId && task.origin === "email" && task.status === "open"
      && isDeliveryConfirmation(task.title)) {
      store.patch("tasks", task.id, { dueDeadlineId: id, status: "done" });
    }
  }
  return { deadline };
}
