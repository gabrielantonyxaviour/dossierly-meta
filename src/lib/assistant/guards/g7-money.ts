import { findAmounts } from "./detect";
import { drop, keep, type Guard } from "./types";

/**
 * G7 money: a zloty amount must be in the ledger (the fees data, the letter's own fields, the plan prices, or
 * what the person typed). Any other amount removes its sentence.
 */
export const g7Money: Guard = (sentence, ctx) =>
  findAmounts(sentence).every((a) => ctx.ledger.amounts.has(a.grosz)) ? keep(sentence) : drop();
