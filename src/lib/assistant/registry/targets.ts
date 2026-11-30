import type { PageId } from "./pages";

export interface TargetDef {
  id: string;
  page: PageId | "app";
  tab?: "timeline" | "dates" | "documents" | "tasks";
  field?: "route" | "inbox" | "done" | "date";
  when?: "needs_delivery" | "has_deadline" | "readable";
  conditional?: true;
  file: string;
  since: "s2" | "s3" | "s5";
  captionKey: `assistant.target.${string}`;
}

function target<I extends string>(id: I, page: TargetDef["page"], file: string,
  options: Partial<Pick<TargetDef, "tab" | "field" | "when" | "conditional" | "since">> = {}) {
  return { id, page, file: `src/components/app/${file}`, captionKey: `assistant.target.${id}` as const,
    since: "s2" as const, ...options };
}

export const LIVE_TARGETS = [
  target("nav.home", "app", "shell/nav.ts"),
  target("nav.case", "app", "shell/nav.ts"),
  target("nav.look", "app", "shell/nav.ts"),
  target("nav.counter", "app", "shell/nav.ts"),
  target("home.next_step", "home", "home/NextStepCard.tsx"),
  target("case.tab.timeline", "case", "case/CaseScreen.tsx"),
  target("case.tab.dates", "case", "case/CaseScreen.tsx"),
  target("case.tab.documents", "case", "case/CaseScreen.tsx"),
  target("case.tab.tasks", "case", "case/CaseScreen.tsx"),
  target("case.documents.list", "case", "case/CaseTabs.tsx",
    { tab: "documents" }),
  target("letter.delivery.route", "letter", "look/TaxDelivery.tsx",
    { when: "needs_delivery", field: "route" }),
  target("letter.delivery.inbox", "letter", "look/TaxDelivery.tsx",
    { when: "needs_delivery", field: "inbox", conditional: true }),
  target("letter.delivery.done", "letter", "look/TaxDelivery.tsx",
    { when: "needs_delivery", field: "done", conditional: true }),
  target("letter.delivery.date", "letter", "look/TaxDelivery.tsx",
    { when: "needs_delivery", field: "date" }),
  target("letter.delivery.count", "letter", "case/LetterDelivery.tsx",
    { when: "needs_delivery" }),
  target("letter.deadline_card", "letter", "case/DocumentDetail.tsx",
    { when: "has_deadline" }),
  target("letter.read_with_look", "letter", "case/DocumentDetail.tsx",
    { when: "readable" }),
  target("deadline.countdown", "deadline", "case/DeadlineDetail.tsx"),
  target("deadline.steps", "deadline", "case/DeadlineDetail.tsx"),
  target("deadline.law", "deadline", "case/DeadlineDetail.tsx"),
  target("deadline.mark_answered", "deadline", "case/DeadlineDone.tsx"),
] as const;

export const TARGETS: readonly TargetDef[] = [...LIVE_TARGETS,
  target("letter.summary", "letter", "case/LetterSummary.tsx",
    { since: "s3" }),
  target("letter.adviser_pack", "letter", "case/AdviserPack.tsx",
    { since: "s3" }),
  target("letter.draft.make", "letter", "residence/DraftReply.tsx",
    { since: "s3" }),
  target("letter.draft.text", "letter", "residence/DraftReply.tsx",
    { since: "s3" }),
  target("letter.draft.copy", "letter", "residence/DraftReply.tsx",
    { since: "s3" }),
  target("home.people_strip", "home", "people/PeopleStrip.tsx",
    { since: "s5" }),
  target("stage.path", "residence", "residence/StageScreen.tsx",
    { since: "s5" }),
  target("waiting.show_this", "residence", "residence/WaitingStage.tsx",
    { since: "s5" }),
  target("stay.print", "stay", "residence/ShowStay.tsx",
    { since: "s5" }),
  target("look.capture", "look", "look/LookCapture.tsx",
    { since: "s5" }),
  target("look.confirm.delivery", "look", "look/LookConfirm.tsx",
    { since: "s5" }),
  target("look.confirm.save", "look", "look/LookConfirm.tsx",
    { since: "s5" }),
  target("people.add", "people", "people/PeopleScreen.tsx",
    { since: "s5" }),
  target("people.add.name", "people", "people/PeopleScreen.tsx",
    { since: "s5" }),
  target("people.add.save", "people", "people/PeopleScreen.tsx",
    { since: "s5" }),
  target("connections.forward_address", "settings", "connections/ConnectionsScreen.tsx",
    { since: "s5" }),
];

export type TargetId = typeof LIVE_TARGETS[number]["id"];
export const TARGET_IDS = LIVE_TARGETS.map(t => t.id);
export const targetById = (id: string) => TARGETS.find(t => t.id === id);
