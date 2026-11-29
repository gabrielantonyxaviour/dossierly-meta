import type { Masker } from "../../mask";
import type { CaseSnapshot } from "../../case/types";
import type { Ledger } from "../ledger";
import type { StageKey } from "../registry/labels";

export interface ToolCtx {
  snapshot: CaseSnapshot;
  masker: Masker;
  ledger: Ledger;
  now: Date;
}

/** What a tool hands back: the text the model sees, and the live line to show while it ran. */
export interface ToolOutcome {
  content: string;
  stage: StageKey | null;
}

/** An error the model can act on: what was wrong and one valid example of the call. */
export const toolError = (error: string, example?: unknown): string =>
  JSON.stringify({ error, ...(example === undefined ? {} : { example }) });
