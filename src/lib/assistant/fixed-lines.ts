/*
 * Sentences Mila's server says itself, never the model: the boundary line, the date line, and so on. Each is a
 * message KEY resolved per locale. English values live here until the owner moves them into the `assistant`
 * messages namespace (key `assistant.line.boundary` is `line.boundary` there); a key found in the messages wins.
 */
import type { Locale } from "@/lib/i18n/locales";
import { translator } from "@/lib/i18n/translate";
import type { Namespace } from "@/messages";
import { PAGE_LABELS_EN, STAGE_EN } from "./registry/labels";

export const LINE_KEYS = {
  boundary: "assistant.line.boundary",
  canDo1: "assistant.line.can_do_1",
  canDo2: "assistant.line.can_do_2",
  canDo3: "assistant.line.can_do_3",
  dateOnly: "assistant.line.date_only_from_letters",
  findInCase: "assistant.line.find_in_case",
  nothingLeft: "assistant.line.nothing_left",
  capReached: "assistant.line.cap_reached",
  notInCase: "assistant.line.not_in_case",
  noPageItem: "assistant.line.nothing_to_read_here",
} as const;
export type LineKey = (typeof LINE_KEYS)[keyof typeof LINE_KEYS];

export const SUGGEST_KEYS = {
  deadlineForLetter: "assistant.suggest.deadline_for_letter",
  lawForDeadline: "assistant.suggest.law_for_deadline",
  whatsNext: "assistant.suggest.whats_next",
} as const;

export const FIXED_LINES_EN: Record<string, string> = {
  [LINE_KEYS.boundary]:
    "I can't tell you what to do, predict what an office will decide, or act as a lawyer or tax adviser.",
  [LINE_KEYS.canDo1]: "Explain what a letter says",
  [LINE_KEYS.canDo2]: "Count a deadline from the date your letter arrived",
  [LINE_KEYS.canDo3]: "Show you the law text behind a date",
  [LINE_KEYS.dateOnly]: "I can only give dates counted from your letters.",
  [LINE_KEYS.findInCase]: "You can find this in your Case.",
  [LINE_KEYS.nothingLeft]: "I can't answer that reliably. Try asking about a specific letter or deadline.",
  [LINE_KEYS.capReached]: "I had to stop before finishing. Here is what I found so far.",
  [LINE_KEYS.notInCase]: "That is not in this case.",
  [LINE_KEYS.noPageItem]: "There is nothing I can read on this page.",
  [SUGGEST_KEYS.deadlineForLetter]: "When is my reply due?",
  [SUGGEST_KEYS.lawForDeadline]: "Show me the law behind this date",
  [SUGGEST_KEYS.whatsNext]: "What should I do next?",
};

const NS = "assistant" as Namespace;
const ENGLISH: Record<string, string> = { ...FIXED_LINES_EN, ...PAGE_LABELS_EN, ...STAGE_EN };

/** The sentence for a key in this locale: the messages first, then the English value, else the key itself. */
export function fixedLine(key: string, locale: Locale): string {
  const short = key.replace(/^assistant\./, "");
  const found = translator(locale, NS)(short);
  if (found !== short) return found;
  return ENGLISH[key] ?? key;
}

export type LineResolver = (key: string) => string;
export const resolverFor = (locale: Locale): LineResolver => (key) => fixedLine(key, locale);

/** The boundary line followed by the three things Mila can do instead, one per line. */
export function boundaryReply(resolve: LineResolver): string {
  return [resolve(LINE_KEYS.boundary), ...[LINE_KEYS.canDo1, LINE_KEYS.canDo2, LINE_KEYS.canDo3].map((k) => `- ${resolve(k)}`)]
    .join("\n");
}
