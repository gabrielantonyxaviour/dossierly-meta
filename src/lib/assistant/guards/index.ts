/*
 * The reply guards (docs/agent-design.md 4.5), deterministic, run on the whole reply after the placeholders are
 * restored and the tokens rendered. Each guard looks at one sentence at a time: it keeps it, rewrites it (G1) or
 * removes it, and may add one fixed line at the end. Nothing is generated here: a trim only ever shortens.
 */
import { LINE_KEYS, type LineKey } from "../fixed-lines";
import { gContact } from "./g-contact";
import { g1Dates } from "./g1-dates";
import { g2Advice } from "./g2-advice";
import { g3Claims } from "./g3-claims";
import { g4Screen } from "./g4-screen";
import { g5Leaks } from "./g5-leaks";
import { g6Law } from "./g6-law";
import { g7Money } from "./g7-money";
import { g8Placeholders } from "./g8-placeholders";
import { joinReply, splitReply } from "./sentences";
import type { Guard, GuardCtx, GuardId, GuardResult } from "./types";

export { isAdviceAsk } from "./g2-advice";
export type { GuardCtx, GuardResult } from "./types";

/** Placeholders first (so nothing else reads a stray one), the date rewrite last. */
const ORDER: Array<[GuardId, Guard]> = [
  ["G8", g8Placeholders], ["contact", gContact], ["G5", g5Leaks], ["G3", g3Claims], ["G2", g2Advice],
  ["G4", g4Screen], ["G6", g6Law], ["G7", g7Money], ["G1", g1Dates],
];

export function runGuards(reply: string, ctx: GuardCtx): GuardResult {
  const trims = new Map<GuardId, number>();
  const lines: LineKey[] = [];
  const kept = splitReply(reply.normalize("NFC")).map((sentences) => sentences.flatMap((original) => {
    let text = original;
    for (const [id, guard] of ORDER) {
      const v = guard(text, ctx);
      if ("drop" in v) {
        trims.set(id, (trims.get(id) ?? 0) + 1);
        if (v.line && !lines.includes(v.line)) lines.push(v.line);
        return [];
      }
      if (v.line && !lines.includes(v.line)) lines.push(v.line);
      text = v.text;
    }
    return [text];
  }));
  const body = joinReply(kept);
  const added = lines.map((k) => ctx.resolve(k));
  const emptied = body.length === 0;
  const parts = [body, ...added].filter(Boolean);
  return {
    text: parts.length ? parts.join("\n") : ctx.resolve(LINE_KEYS.nothingLeft),
    trims: [...trims].map(([guard, sentences]) => ({ guard, sentences })),
    lines: lines.length || !emptied ? lines : [LINE_KEYS.nothingLeft],
    emptied,
  };
}
