/*
 * Provisional English values for the registry's message keys, so the server can label a saved chat and tests can
 * read them. The owner writes the real copy in the messages; a key found there wins (see ../fixed-lines.ts).
 * Stage keys are what a turn streams while it works; the client resolves them.
 */
import { PAGE_IDS, PAGES, type PageId } from "./pages";

export const STAGE_KEYS = [
  "stage.reading_case", "stage.reading_letter", "stage.counting", "stage.quoting", "stage.checking",
  "stage.finding_place",
] as const;
export type StageKey = (typeof STAGE_KEYS)[number];

export const STAGE_EN: Record<StageKey, string> = {
  "stage.reading_case": "Reading your case",
  "stage.reading_letter": "Reading the letter",
  "stage.counting": "Counting the deadline",
  "stage.quoting": "Finding the article",
  "stage.finding_place": "Finding it in the app",
  "stage.checking": "Checking the answer",
};

const TITLES: Record<PageId, string> = {
  home: "Home", case: "Your case", letter: "This letter", deadline: "This deadline", residence: "Your residence steps",
  people: "People", look: "Letters", stay: "Proof of stay", plan: "Plan", settings: "Settings",
  notifications: "Notifications", help: "Help", other: "This page",
};

const PROMPTS: Record<PageId, [string, string, string]> = {
  home: ["What should I do next?", "What is coming up in my case?", "Where does my case stand?"],
  case: ["What is due soon?", "Which letters have I received?", "What documents are still missing?"],
  letter: ["What does this letter want?", "When is my reply due?", "Which law does this rely on?"],
  deadline: ["When is my reply due?", "How was this date counted?", "Show me the law behind this date."],
  residence: ["What happens at this step?", "What do I still need to prepare?", "Where does my case stand?"],
  people: ["Whose case am I looking at?", "What is due soon for this person?", "What can I do on this page?"],
  look: ["How do I read a letter here?", "What happens to the letter after it is read?", "What is due soon?"],
  stay: ["What is this page for?", "Which law does it quote?", "What do I need to show with it?"],
  plan: ["What does each plan include?", "How many questions can I ask a day?", "What is free?"],
  settings: ["What can I change here?", "How do letters reach my case?", "How do I erase my data?"],
  notifications: ["What is new in my case?", "What is due soon?", "Which letter is this about?"],
  help: ["What can Mila do?", "What can Mila not do?", "How do I count a deadline?"],
  other: ["What can I do on this page?", "What is due soon?", "Where does my case stand?"],
};

/** Every registry key with its provisional English value. */
export const PAGE_LABELS_EN: Record<string, string> = Object.fromEntries(
  PAGE_IDS.flatMap((id) => [
    [PAGES[id].titleKey, TITLES[id]],
    ...PAGES[id].promptKeys.map((key, i) => [key, PROMPTS[id][i]] as const),
  ]),
);

export const TARGET_LABELS_EN: Record<string, string> = {
  "assistant.target.nav.home": "Home",
  "assistant.target.nav.case": "Your case",
  "assistant.target.nav.look": "Read a letter",
  "assistant.target.nav.counter": "At the counter",
  "assistant.target.home.next_step": "Your next step",
  "assistant.target.case.tab.timeline": "Timeline",
  "assistant.target.case.tab.dates": "Dates",
  "assistant.target.case.tab.documents": "Documents",
  "assistant.target.case.tab.tasks": "Tasks",
  "assistant.target.case.documents.list": "Your letters and documents",
  "assistant.target.letter.delivery.route": "How the letter reached you",
  "assistant.target.letter.delivery.inbox": "Which online inbox",
  "assistant.target.letter.delivery.done": "Collected or opened",
  "assistant.target.letter.delivery.date": "The date it reached you",
  "assistant.target.letter.delivery.count": "Count the deadline",
  "assistant.target.letter.deadline_card": "Your counted deadline",
  "assistant.target.letter.read_with_look": "Read it with Look",
  "assistant.target.deadline.countdown": "Days left and the due date",
  "assistant.target.deadline.steps": "How the date was counted",
  "assistant.target.deadline.law": "The law behind this date",
  "assistant.target.deadline.mark_answered": "Mark as answered",
  "assistant.target.letter.summary": "What the office asks",
  "assistant.target.letter.adviser_pack": "Your adviser pack",
  "assistant.target.letter.draft.make": "Write a draft",
  "assistant.target.letter.draft.text": "Your reply draft",
  "assistant.target.letter.draft.copy": "Copy your draft",
  "assistant.target.home.people_strip": "People in your case",
  "assistant.target.stage.path": "Your residence steps",
  "assistant.target.waiting.show_this": "Show this at the office",
  "assistant.target.stay.print": "Print your proof of stay",
  "assistant.target.look.capture": "Capture a letter",
  "assistant.target.look.confirm.delivery": "Confirm delivery",
  "assistant.target.look.confirm.save": "Save the letter",
  "assistant.target.people.add": "Add a person",
  "assistant.target.people.add.name": "Their name",
  "assistant.target.people.add.save": "Save this person",
  "assistant.target.connections.forward_address": "Your forwarding address"
};

export const WALK_EN: Record<string, string> = {
  "wt.count_deadline.title": "Count your deadline",
  "wt.cd.open": "Open the letter you want to count.",
  "wt.cd.route": "Choose how the letter reached you.",
  "wt.cd.inbox": "Choose the inbox it arrived in.",
  "wt.cd.done": "Say whether you collected or opened it.",
  "wt.cd.date": "Pick the date it reached you. Check your receipt or inbox yourself: I can't see it.",
  "wt.cd.count": "Check your answers, then tap Count the deadline.",
  "wt.cd.result": "This is your deadline, with the steps and the law it rests on.",
  "wt.cd.stop_counted": "This letter's deadline is already counted. Here it is.",
  "wt.cd.stop_no_rule": "This letter states no reply period I can count from.",
  "wt.cd.stop_not_letter": "That is not a letter from an office. Open one that asks you to reply.",
  "wt.answer_summons.title": "Answer a summons",
  "wt.as.open": "Open the summons you want to answer.",
  "wt.as.read": "Read what the office asks you to do.",
  "wt.as.count": "Count the deadline on the letter.",
  "wt.as.draft": "Tap Write a draft.",
  "wt.as.review": "Read your draft and check the details.",
  "wt.as.copy": "Copy the draft.",
  "wt.as.send": "Send it yourself. Mila never sends anything.",
  "wt.edge": "Continue outside Dossierly yourself.",
  "suggest.route_tell": "Tell me",
  "suggest.route_fill": "Fill it here",
  "suggest.route_show": "Show me in the app",
  "suggest.save_on_letter": "Save it on the letter",
  "line.routes_intro": "{title}. Choose how:",
  "line.starting_walkthrough": "I'll show you step by step. You make every tap.",
  "line.cant_show": "I can't show that from here.",
  "line.eye_off": "I can't see this page. Turn the eye on and ask again.",
  "line.preview_not_saved": "This is a count only. Nothing is saved until you tap Count on the letter.",
  "line.already_counted": "This letter's deadline is already counted.",
  "line.no_period": "This letter states no reply period I can count from.",
  "block.preview_title": "Counted, not saved",
  "block.preview_from": "Counting from {date}"
};
