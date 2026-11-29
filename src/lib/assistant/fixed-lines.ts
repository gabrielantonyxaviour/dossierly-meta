/** Server-owned reply lines are resolved from the assistant message catalogue. */
import type { Locale } from "@/lib/i18n/locales";
import { translator } from "@/lib/i18n/translate";

import { TARGET_LABELS_EN, WALK_EN } from "./registry/labels";

export const LINE_KEYS = {
  boundary: "assistant.line.boundary",
  canDo1: "assistant.line.can_do_1",
  canDo2: "assistant.line.can_do_2",
  canDo3: "assistant.line.can_do_3",
  removedAdvice: "assistant.line.removed_advice",
  typedDate: "assistant.line.typed_date",
  cannotAct: "assistant.line.cannot_act",
  removedUnchecked: "assistant.line.removed_unchecked",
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

export function fixedLine(key: string, locale: Locale): string {
  const short = key.replace(/^assistant\./, "");
  const found = translator(locale, "assistant")(short);
  return found === short ? (WALK_EN[short] ?? TARGET_LABELS_EN[`assistant.${short}`] ?? key) : found;
}

export type LineResolver = (key: string) => string;
export const resolverFor =
  (locale: Locale): LineResolver =>
  (key) =>
    fixedLine(key, locale);

/** The boundary line followed by the three things Mila can do instead, one per line. */
export function boundaryReply(resolve: LineResolver): string {
  return [
    resolve(LINE_KEYS.boundary),
    ...[LINE_KEYS.canDo1, LINE_KEYS.canDo2, LINE_KEYS.canDo3].map((k) => `- ${resolve(k)}`),
  ].join("\n");
}
