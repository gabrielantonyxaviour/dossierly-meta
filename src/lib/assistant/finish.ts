/*
 * The end of a turn: restore this turn's placeholders, render the fact tokens, run the guards over the whole reply,
 * then build blocks, refs and chips from the ledger. Nothing after the guards can add model words.
 */
import type { Locale } from "@/lib/i18n/locales";
import type { Masker } from "../mask";
import type { CaseSnapshot } from "../case/types";
import { buildExtras } from "./blocks";
import { LINE_KEYS, resolverFor } from "./fixed-lines";
import { runGuards, type GuardCtx } from "./guards";
import type { GuideState } from "./guide/gate";
import { withoutProtocolWords } from "./guards/g5-leaks";
import { applyG9 } from "./guards/g9-guide";
import { wrongReplyScript } from "./guards/reply-script";
import type { Ledger } from "./ledger";
import { protectedTerms } from "./masking";
import { renderTokens } from "./render";
import type { Block, Ref, Suggestion, UiAction } from "./schema";

export interface Finished {
  text: string;
  ui_actions?: UiAction[];
  blocks: Block[];
  refs: Ref[];
  suggestions: Suggestion[];
  /** Content-free: which guard cut how many sentences. Never shown to the person. */
  trims: Array<{ guard: string; sentences: number }>;
}

export function finishReply(args: {
  raw: string;
  masker: Masker;
  ledger: Ledger;
  snapshot: CaseSnapshot;
  locale: Locale;
  toolsUsed: Set<string>;
  deadlineId?: string;
  guide?: GuideState;
}): Finished {
  const { raw, masker, ledger, snapshot, locale, toolsUsed } = args;
  const rendered = renderTokens(masker.restore(raw.normalize("NFC")), ledger, locale);
  const resolve = resolverFor(locale);
  const guide = args.guide;
  const actions = guide && !guide.menu ? guide.actions : [];
  const pointing = actions.some(a => a.type === "point");
  const missingPoint = guide?.intent.kind === "where" && !pointing;
  const motion = guide ? { ui_actions: missingPoint ? [] : actions } : {};
  const wrongLanguage = wrongReplyScript(withoutProtocolWords(raw, locale), locale);
  const base = {
    locale,
    ledger,
    resolve,
    protectedTerms: protectedTerms(snapshot),
    decisionOutcome: snapshot.profile.decision?.outcome,
  };
  const provisional = buildExtras(ledger, snapshot, rendered, toolsUsed);
  const ctx: GuardCtx = { ...base, blockCount: provisional.blocks.length, pointing };
  const guarded = runGuards(wrongLanguage ? "" : rendered.text, ctx);
  const stepEmpty = guide?.intent.kind === "step" && guarded.emptied && guarded.lines.includes(LINE_KEYS.nothingLeft);
  const text = guide ? applyG9(stepEmpty ? "" : guarded.text, guide, resolve) : guarded.text;
  const preview = ledger.previews.at(-1);
  const suggestions = guide?.menu ?? [];
  const refusedMove = missingPoint || (guide?.refusals.includes("not_in_case") && !actions.length);
  if (guide?.menu || (guarded.emptied && !preview) || refusedMove)
    return { text, blocks: [], refs: [], suggestions, ...motion, trims: guarded.trims };
  const firstOpen = guarded.lines.includes(LINE_KEYS.typedDate)
    ? snapshot.deadlines.filter((d) => d.status === "open").sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]
    : undefined;
  const extras = buildExtras(
    ledger,
    snapshot,
    { text: guarded.text, dateIds: new Set() },
    toolsUsed,
    args.deadlineId ?? firstOpen?.id,
  );
  return { ...extras, text: preview ? [text, resolve("line.preview_not_saved")].join("\n") : text,
    suggestions: guide?.intent.kind === "step" ? [] : extras.suggestions, ...motion, trims: guarded.trims };
}

/**
 * What a capped turn says: the cap line, then the items the turn read, each with its date as a token. It is built
 * from the ledger alone, so it cannot say anything the case does not hold.
 */
export function capSummary(ledger: Ledger, locale: Locale): string {
  const resolve = resolverFor(locale);
  const lines = ledger.touched.slice(0, 6).map((t) => {
    const id = t.date ? ledger.dates.find((d) => d.iso === t.date)?.id : undefined;
    return `- ${t.title}${id ? `: {{date:${id}}}` : ""}`;
  });
  return [resolve(LINE_KEYS.capReached), ...lines].join("\n");
}
