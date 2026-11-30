import { LOCALES, type Locale } from "@/lib/i18n/locales";
import { fixedLine } from "../fixed-lines";
import { TARGETS } from "../registry/targets";
import { WALKTHROUGHS } from "../registry/walkthroughs";
import { TOOL_DEFS } from "../tools";
import { matchesAny } from "./phrases";
import { drop, keep, type Guard, type GuardCtx } from "./types";

function alternatives(values: string[]) {
  return [...new Set(values)].sort((a, b) => b.length - a.length)
    .map(value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
}

const guideIds = alternatives([
  ...TARGETS.flatMap(t => [t.id, t.captionKey]),
  ...WALKTHROUGHS.flatMap(w => [w.id, w.titleKey, ...w.steps.flatMap(s => [s.sayKey, `${w.id}.${s.id}`])]),
]);
const stepIds = alternatives(WALKTHROUGHS.flatMap(w => w.steps.map(s => s.id)));
const tools = alternatives([...TOOL_DEFS.map(t => t.function.name), "search_official",
  "draft_start", "draft_update", "draft_discard", "compute_deadline", "summons_rule", "assistTool"]);
const internal = `(?:${guideIds}|${tools}|${stepIds})`;
// A bare id after the complete visible caption is redundant, including single-word ids like "date".
const captions = alternatives(LOCALES.flatMap(locale => TARGETS.map(t => fixedLine(t.captionKey, locale))));
const captionTag = new RegExp(`(?<![\\p{L}\\p{M}])(${captions})\\s+${internal}(?=\\s*(?:[.!?।,;:]|$))`, "giu");
const annotation = new RegExp(`\\(\\s*\`?${internal}\`?\\s*\\)|\`${internal}\``, "gi");
const registryId = new RegExp(`\\b(?:${guideIds})\\b`, "gi");
const toolId = new RegExp(`\\b(?:${tools}|data-assist-[a-z-]+|wt_[a-z_]+)\\b`, "gi");
// Step ids such as "open" and "date" also occur in English captions and ordinary instructions.
const stepKey = "step(?:[ _-]?id)?(?: is)?";
const stepReference = new RegExp(`\\b${stepKey}(?:\\s*[:=#]\\s*|\\s+)(?:${stepIds})\\b`, "gi");
const loneStep = new RegExp(`^(?:${stepIds})[.!?]?$`, "i");
const untranslatedStep = new RegExp(`\\b(?:${stepIds})\\b`, "gi");
const style = ["rules", "narration", "openers"] as const;

function stripGuideReferences(text: string, locale: Locale) {
  const prose = text.replace(captionTag, "$1").replace(annotation, "").replace(registryId, "")
    .replace(stepReference, "");
  return locale !== "en" && /\p{Script=Devanagari}|\p{Script=Cyrillic}|\p{Script=Tamil}/u.test(prose)
    ? prose.replace(untranslatedStep, "") : prose;
}

/** Protocol words contribute no evidence about the language of the surrounding reply. */
export function withoutProtocolWords(text: string, locale: Locale) {
  return stripGuideReferences(text, locale).replace(toolId, "");
}

function holdsFact(sentence: string, ctx: GuardCtx): boolean {
  if (/\p{Nd}/u.test(sentence)) return true;
  const lower = sentence.toLowerCase();
  return ctx.protectedTerms.some((t) => lower.includes(t.toLowerCase()));
}

export const g5Leaks: Guard = (sentence, ctx) => {
  if (/\{\{|\}\}/.test(sentence)) return drop();
  const fact = holdsFact(sentence, ctx);
  if (!fact && style.some((kind) => matchesAny(sentence, kind))) return drop();
  const prose = stripGuideReferences(sentence, ctx.locale);
  if (loneStep.test(prose.trim())) return drop();
  const stripped = prose.replace(toolId, (name: string, offset: number) => {
    if (name.toLowerCase() === "navigate" && /^\s+to\b/i.test(prose.slice(offset + name.length))) return name;
    return ctx.resolve("target.nav.case").toLowerCase();
  });
  if (stripped !== prose && !fact) return drop();
  if (stripped === sentence) return keep(sentence);
  const cleaned = stripped.replace(/\(\s*\)/g, "").replace(/ {2,}/g, " ").replace(/\s+([.,!?;:।])/gu, "$1").trim();
  return /[\p{L}\p{N}]/u.test(cleaned) ? keep(cleaned) : drop();
};
