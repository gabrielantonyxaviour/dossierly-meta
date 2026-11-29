import { matchesAny } from "./phrases";
import { drop, keep, type Guard, type GuardCtx } from "./types";

const toolNames = [
  "get_case_item", "get_letter", "quote_article", "residence_status", "search_official", "app_guide", "point_at",
  "start_walkthrough", "draft_start", "draft_update", "draft_discard", "count_deadline", "compute_deadline",
  "summons_rule", "assistTool", "data-assist-[a-z-]+", "wt_[a-z_]+",
];
const style = ["rules", "narration", "openers"] as const;
const ids = new RegExp(`\\b(?:${toolNames.join("|")})\\b`, "g");

function holdsFact(sentence: string, ctx: GuardCtx): boolean {
  if (/\p{Nd}/u.test(sentence)) return true;
  const lower = sentence.toLowerCase();
  return ctx.protectedTerms.some((t) => lower.includes(t.toLowerCase()));
}

export const g5Leaks: Guard = (sentence, ctx) => {
  if (/\{\{|\}\}/.test(sentence)) return drop();
  const fact = holdsFact(sentence, ctx);
  if (!fact && style.some((kind) => matchesAny(sentence, kind))) return drop();
  const stripped = sentence.replace(ids, "your case");
  return stripped !== sentence && !fact ? drop() : keep(stripped);
};
