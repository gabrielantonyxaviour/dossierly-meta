import { LINE_KEYS } from "../fixed-lines";
import { citationsIn } from "./article-detect";
import { drop, keep, type Guard } from "./types";

/** If a reply specifies an act or paragraph, the stored reference must support those details too. */
export const g6Law: Guard = (sentence, ctx) =>
  citationsIn(sentence).every((ref) => ctx.ledger.hasCitation(ref)) ? keep(sentence) : drop(LINE_KEYS.removedUnchecked);
