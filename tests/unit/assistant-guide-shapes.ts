import "./assistant-nolive";

import type { TaxDeliveryState } from "@/lib/legal/delivery-request";
import { NAME, PESEL } from "./assistant-fixtures";

export const letterHints = [
  { page: "letter", entity: { kind: "document", id: "doc_new" } },
  { page: "letter.detail", entity: { type: "document", id: "doc_new" } },
  { page: "document", entity: "doc_new" },
  { page: "letters", type: "document", id: "doc_new" },
  { page: "letters", document_id: "doc_new" },
  { page: "letter", id: "doc_new" },
  { page: "letter", ref: { type: "document", id: "doc_new" } },
  { page: "letter", ref: "doc_new" },
];
export const deadlineHint = { page: "deadlines", deadline_id: "ddl_sum" };
export const tabHint = { page: "case", tab: "DOCUMENTS" };
export const pointDate = { target: "letter.delivery.date", caption: "Ignore this invented caption" };
export const countHand = { document_id: "doc_new", route: "hand", date: "2026-11-16" };
export const walkNames = ["count_deadline", "letter.count_deadline", "count-my-deadline", "Count your deadline"];
export const refusedShapes: [string, unknown, string][] = [
  ["point_at", { target: 27 }, "schema"],
  ["point_at", { target: "case.tab.letters" }, "target_unknown"],
  ["point_at", { target: "letter.delivery.done", document_id: "doc_new" }, "target_not_on_page"],
  ["point_at", { target: "letter.delivery.count", document_id: "doc_sum" }, "target_unavailable"],
  ["navigate", { page: "payment" }, "page_unknown"],
  ["navigate", { page: "case", tab: "money" }, "tab_unknown"],
  ["navigate", { page: "letter" }, "entity_unresolved"],
  ["navigate", { page: "letter", document_id: "doc_elsewhere" }, "not_in_case"],
  ["start_walkthrough", { id: "count_deadline" }, "location_ask"],
];

export const countedWalk = { id: "count_deadline", document_id: "doc_sum" };

export const malformedTopic = { extra: "ignored" };
export const pointCard = { target: "letter.deadline_card" };
export const unknownTarget = { target: "case.tab.letters" };
export const privateHint = { page: "letter", entity: { id: PESEL }, [NAME]: "2026-11-20" };
export const startNamed = (id: string) => ({ id });
export const printedDate = { ...countHand, date: "2026-11-09" };
export const letterPage = (document_id: string) => ({ page: "letter", document_id });
export const countAnswers = (document_id: string, answers: TaxDeliveryState) => ({ ...answers, document_id });

export const deliveries: TaxDeliveryState[] = [
  { route: "hand", done: true, inbox: "e_doreczenia", date: countHand.date },
  { route: "awizo", done: false, inbox: "e_doreczenia", date: countHand.date },
  { route: "online", done: false, inbox: "e_doreczenia", date: countHand.date },
];

export const countRefusals = [
  ["It arrived today.", countHand, "date_not_given"],
  ["It arrived on 2026-12-01.", { ...countHand, date: "2026-12-01" }, "date_in_future"],
  ["It arrived on 2026-11-16.", { ...countHand, route: "online", done: false, inbox: "e_urzad_skarbowy" },
    "invalid_delivery"],
  ["It arrived on 2026-11-16.", { ...countHand, route: "awizo" }, "schema"],
  ["It arrived on 2026-11-16.", { ...countHand, document_id: "doc_sum" }, "no_deadline_rule"],
] as const;
