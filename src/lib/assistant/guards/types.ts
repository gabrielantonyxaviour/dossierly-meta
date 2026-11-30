import type { Locale } from "@/lib/i18n/locales";
import type { Ledger } from "../ledger";
import type { LineKey, LineResolver } from "../fixed-lines";

export type GuardId = "G1" | "G2" | "G3" | "G4" | "G5" | "G6" | "G7" | "G8" | "contact";

export interface GuardCtx {
  locale: Locale;
  ledger: Ledger;
  resolve: LineResolver;
  /** How many blocks the reply carries (guard G4: "on your screen" is only true next to one). */
  blockCount: number;
  pointing?: boolean;
  /** Names of the person and household: a sentence holding one is never cut by narration rules (G5). */
  protectedTerms: string[];
  decisionOutcome?: "approved" | "refused";
}

/** A sentence stays (possibly rewritten) or goes, optionally adding one fixed line to the end of the reply. */
export type Verdict = { text: string; line?: LineKey } | { drop: true; line?: LineKey };

export type Guard = (sentence: string, ctx: GuardCtx) => Verdict;

export interface Trim { guard: GuardId; sentences: number }

export interface GuardResult {
  text: string;
  /** Content-free record of what was cut: guard id and a count, nothing else. */
  trims: Trim[];
  /** Fixed lines added, by key, in order. */
  lines: LineKey[];
  /** True when nothing of the model's reply was left. */
  emptied: boolean;
}

export const keep = (text: string, line?: LineKey): Verdict => ({ text, line });
export const drop = (line?: LineKey): Verdict => ({ drop: true, ...(line ? { line } : {}) });
