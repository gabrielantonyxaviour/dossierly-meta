import type { PageId } from "./pages";

export type Done = { kind: "route"; pattern: string } | { kind: "visible" | "filled"; target: string }
  | { kind: "event"; name: string } | { kind: "manual" };
export type When = { value: string; in: readonly string[] } | { family: "tax" } | { letter: "needs_delivery" };
export interface Step {
  id: string;
  page: PageId;
  target: string | null;
  sayKey: string;
  done: Done;
  route?: string;
  when?: readonly When[];
  confirm?: true;
  sub?: string;
  outside?: true;
}
export interface Stop {
  if: "letter_counted" | "letter_no_rule" | "not_a_letter" | "item_gone" | "edge";
  sayKey: string;
  then: "end" | "back" | "point";
  target?: string;
}
export interface Walkthrough {
  id: string;
  live: boolean;
  titleKey: string;
  entity: "document";
  entity_fields: Record<string, string>;
  draft_kind?: string;
  steps: readonly Step[];
  stops: readonly Stop[];
}

const letter = "/app/case/documents/:id";
const open = { id: "open", page: "case", route: "/app/case?tab=documents", target: "case.documents.list",
  done: { kind: "route", pattern: letter } } as const;
const ev = (name: string): Done => ({ kind: "event", name });
const manual = { kind: "manual" } as const;
const commonStops: Stop[] = [
  { if: "not_a_letter", sayKey: "wt.cd.stop_not_letter", then: "back" },
  { if: "item_gone", sayKey: "line.not_in_case", then: "end" },
];
const countSteps: Step[] = [
  { ...open, sayKey: "wt.cd.open" },
  { id: "route", page: "letter", route: letter, target: "letter.delivery.route", sayKey: "wt.cd.route",
    done: ev("delivery.route"), confirm: true },
  { id: "inbox", page: "letter", target: "letter.delivery.inbox", sayKey: "wt.cd.inbox",
    done: ev("delivery.inbox"), confirm: true, when: [{ family: "tax" }, { value: "letter.delivery.route",
      in: ["online"] }] },
  { id: "done", page: "letter", target: "letter.delivery.done", sayKey: "wt.cd.done",
    done: ev("delivery.done"), confirm: true, when: [{ value: "letter.delivery.route", in: ["awizo", "online"] }] },
  { id: "date", page: "letter", target: "letter.delivery.date", sayKey: "wt.cd.date", confirm: true,
    done: { kind: "filled", target: "letter.delivery.date" } },
  { id: "count", page: "letter", target: "letter.delivery.count", sayKey: "wt.cd.count",
    done: ev("saved:confirm_delivery") },
  { id: "result", page: "letter", target: "letter.deadline_card", sayKey: "wt.cd.result", done: manual },
];
const answerSteps: Step[] = [
  { ...open, sayKey: "wt.as.open" },
  { id: "read", page: "letter", route: letter, target: "letter.summary", sayKey: "wt.as.read", done: manual },
  { id: "count", page: "letter", target: "letter.delivery.route", sayKey: "wt.as.count",
    done: ev("saved:confirm_delivery"), sub: "count_deadline", when: [{ letter: "needs_delivery" }] },
  { id: "draft", page: "letter", target: "letter.draft.make", sayKey: "wt.as.draft", done: ev("draft.ready") },
  { id: "review", page: "letter", target: "letter.draft.text", sayKey: "wt.as.review", done: manual },
  { id: "copy", page: "letter", target: "letter.draft.copy", sayKey: "wt.as.copy", done: ev("draft.copied") },
  { id: "send", page: "letter", target: null, sayKey: "wt.as.send", done: manual, outside: true },
];

export const WALKTHROUGHS: readonly Walkthrough[] = [
  { id: "count_deadline", live: true, titleKey: "wt.count_deadline.title", entity: "document",
    entity_fields: { document_id: "id" }, draft_kind: "confirm_delivery", steps: countSteps, stops: [
      { if: "letter_counted", sayKey: "wt.cd.stop_counted", then: "point", target: "letter.deadline_card" },
      { if: "letter_no_rule", sayKey: "wt.cd.stop_no_rule", then: "end" }, ...commonStops,
    ] },
  { id: "answer_summons", live: false, titleKey: "wt.answer_summons.title", entity: "document",
    entity_fields: { document_id: "id" }, draft_kind: "reply_draft", steps: answerSteps,
    stops: [...commonStops, { if: "edge", sayKey: "wt.edge", then: "end" }] },
];
export const LIVE_WALKTHROUGH_IDS = ["count_deadline"] as const;
export const LIVE_DRAFT_KINDS: readonly string[] = [];
export const walkthroughById = (id: string) => WALKTHROUGHS.find(w => w.id === id);
