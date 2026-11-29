import { LINE_KEYS } from "../fixed-lines";
import { matchesAny } from "./phrases";
import { drop, keep, type Guard } from "./types";

/**
 * G4 screen claims: "on your screen" is true only next to a block the reply carries, and "I'm pointing at" is not
 * true at all in this slice. Otherwise the sentence is replaced by where to find the thing in the app.
 */
export const g4Screen: Guard = (sentence, ctx) => {
  if (matchesAny(sentence, "pointing")) return drop(LINE_KEYS.findInCase);
  if (ctx.blockCount === 0 && matchesAny(sentence, "screen")) return drop(LINE_KEYS.findInCase);
  return keep(sentence);
};
