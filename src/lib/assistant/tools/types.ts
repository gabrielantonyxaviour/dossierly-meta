import type { Masker } from "../../mask";
import type { CaseSnapshot } from "../../case/types";
import type { Ledger } from "../ledger";
import type { StageKey } from "../registry/labels";

import type { GuideState } from "../guide/gate";
import type { GuideScope } from "../guide/scope";
import type { RefusalReason } from "../guide/refusal";
import type { Locale } from "../../i18n/locales";
import type { UiAction } from "../schema";

export interface ReadToolCtx {
  snapshot: CaseSnapshot;
  masker: Masker;
  ledger: Ledger;
  now: Date;
}

export interface ToolCtx extends ReadToolCtx {
  guide: GuideState;
  scope: GuideScope;
  locale: Locale;
}

/** What a tool hands back: the text the model sees, and the live line to show while it ran. */
export interface ToolOutcome {
  content: string;
  actions?: UiAction[];
  refusal?: RefusalReason;
  selected?: GuideScope["selected"];
  stage: StageKey | null;
}

/** An error the model can act on: what was wrong and one valid example of the call. */
export const toolError = (error: string, example?: unknown): string =>
  JSON.stringify({ error, ...(example === undefined ? {} : { example }) });
