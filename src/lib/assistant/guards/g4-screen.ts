import { LINE_KEYS } from "../fixed-lines";
import { matchesAny } from "./phrases";
import { drop, keep, type Guard } from "./types";

/** A pointer claim needs a point in this reply. A screen claim needs a point or a visible block. */
export const g4Screen: Guard = (sentence, ctx) => {
  if (!ctx.pointing && matchesAny(sentence, "pointing")) return drop(LINE_KEYS.findInCase);
  if (!ctx.pointing && ctx.blockCount === 0 && matchesAny(sentence, "screen")) return drop(LINE_KEYS.findInCase);
  return keep(sentence);
};
