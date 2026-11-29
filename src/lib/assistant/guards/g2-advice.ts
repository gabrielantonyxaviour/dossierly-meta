import { LINE_KEYS } from "../fixed-lines";
import { matchesAny } from "./phrases";
import { uncheckedOutcome } from "./outcomes";
import { drop, keep, type Guard } from "./types";

export const g2Advice: Guard = (sentence, ctx) => {
  if (matchesAny(sentence, "advice") || uncheckedOutcome(sentence, ctx.decisionOutcome)) {
    return drop(LINE_KEYS.removedAdvice);
  }
  return keep(sentence);
};

/** Only Mila's advice and prediction questions trigger her fixed boundary reply. */
export function isAdviceAsk(text: string): boolean {
  return matchesAny(text, "ask");
}
