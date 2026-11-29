import { LINE_KEYS } from "../fixed-lines";
import { matchesAny } from "./phrases";
import { drop, keep, type Guard } from "./types";

/**
 * G3 claims: Mila never sends, files, submits, pays, logs in or calls anyone, so a sentence saying she did (or
 * will) goes. "Saved", "added", "marked" are kept only when this turn produced a saved ref (nothing writes in
 * this slice, so none does).
 */
export const g3Claims: Guard = (sentence, ctx) => {
  if (matchesAny(sentence, "claims")) return drop(LINE_KEYS.cannotAct);
  if (ctx.ledger.savedRefs.size === 0 && matchesAny(sentence, "savedClaims")) return drop(LINE_KEYS.cannotAct);
  return keep(sentence);
};
