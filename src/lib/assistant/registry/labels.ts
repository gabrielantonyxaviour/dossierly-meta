/*
 * Provisional English values for the registry's message keys, so the server can label a saved chat and tests can
 * read them. The owner writes the real copy in the messages; a key found there wins (see ../fixed-lines.ts).
 * Stage keys are what a turn streams while it works; the client resolves them.
 */
import { PAGE_IDS, PAGES, type PageId } from "./pages";

export const STAGE_KEYS = [
  "stage.reading_case", "stage.reading_letter", "stage.counting", "stage.quoting", "stage.checking",
] as const;
export type StageKey = (typeof STAGE_KEYS)[number];

export const STAGE_EN: Record<StageKey, string> = {
  "stage.reading_case": "Reading your case",
  "stage.reading_letter": "Reading the letter",
  "stage.counting": "Counting the deadline",
  "stage.quoting": "Finding the article",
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
