import { matchesAny } from "./phrases";
import { drop, keep, type Guard, type GuardCtx } from "./types";

/** Tool names, targets and walkthrough ids, and the machinery around them: never shown to the person. */
const IDS = /\b(get_case_item|get_letter|quote_article|residence_status|search_official|app_guide|point_at|navigate|start_walkthrough|draft_start|draft_update|draft_discard|count_deadline|compute_deadline|summons_rule|assistTool|data-assist-[a-z-]+|wt_[a-z_]+)\b/g;
const STRAY_TOKEN = /\{\{|\}\}/;

/** A sentence holding a figure, a date or one of the person's own names is never cut for style (lesson 13). */
function holdsFact(sentence: string, ctx: GuardCtx): boolean {
  if (/\p{Nd}/u.test(sentence)) return true;
  const lower = sentence.toLowerCase();
  return ctx.protectedTerms.some((t) => lower.includes(t.toLowerCase()));
}

/**
 * G5 leaks and narration: talk about Mila's rules, a tool or a leftover token, self-narration ("let me look that
 * up") and content-free openers go, whole sentences only. A sentence with a fact in it stays; if it names a tool,
 * just that name is replaced.
 */
export const g5Leaks: Guard = (sentence, ctx) => {
  if (STRAY_TOKEN.test(sentence)) return drop();
  const fact = holdsFact(sentence, ctx);
  if (!fact && (matchesAny(sentence, "rules") || matchesAny(sentence, "narration") || matchesAny(sentence, "openers"))) return drop();
  const stripped = sentence.replace(IDS, "your case");
  if (stripped !== sentence) return fact ? keep(stripped) : drop();
  return keep(sentence);
};
