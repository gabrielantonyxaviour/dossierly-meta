import { findArticleRefs } from "./detect";
import { drop, keep, type Guard } from "./types";

/**
 * G6 law: an article the reply names must be one this turn quoted (quote_article), one the case's stored rule or
 * the letter names, or one the person typed. Any other article reference removes its sentence.
 */
export const g6Law: Guard = (sentence, ctx) => {
  const refs = findArticleRefs(sentence);
  return refs.every((n) => ctx.ledger.articleNumbers.has(n)) ? keep(sentence) : drop();
};
