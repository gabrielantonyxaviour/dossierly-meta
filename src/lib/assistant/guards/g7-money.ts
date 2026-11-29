import { LINE_KEYS } from "../fixed-lines";
import { findAmounts } from "./detect";
import { drop, keep, type Guard } from "./types";

export const g7Money: Guard = (sentence, ctx) =>
  findAmounts(sentence).every((amount) => ctx.ledger.hasAmount(amount))
    ? keep(sentence)
    : drop(LINE_KEYS.removedUnchecked);
