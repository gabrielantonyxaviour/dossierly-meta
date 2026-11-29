import { guardUserUtterance } from "../../safety";
import { LINE_KEYS } from "../fixed-lines";
import { matchesAny } from "./phrases";
import { drop, keep, type Guard } from "./types";

/**
 * G2 advice and prediction: a sentence that tells the person what to do, recommends, predicts how an office will
 * decide or says what is legal for them goes, and the boundary line is added once.
 */
export const g2Advice: Guard = (sentence) => (matchesAny(sentence, "advice") ? drop(LINE_KEYS.boundary) : keep(sentence));

/**
 * Is the person's own question asking for advice or a prediction? Such a question is never sent to the model:
 * it gets the boundary line and the three things Mila can do instead. Covers every language, whatever the locale.
 */
export function isAdviceAsk(text: string): boolean {
  return guardUserUtterance(text).flagged || matchesAny(text, "ask");
}
