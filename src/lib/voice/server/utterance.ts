import type { VoiceTurn } from "../protocol";
import type { Metric } from "./metrics";
import { looksPolish } from "./util";

export type Via = NonNullable<VoiceTurn["via"]>;

export const side = (u: Utterance) => u.as ?? (looksPolish(u.text) ? "official" : "user");

export interface Utterance {
  id: string;
  text: string;
  via: Via;
  /** Forced attribution (typed text or the test-official clip). */
  as?: "user" | "official";
  /** Held words this turn continues (a pause mid-sentence), already included in `text`. */
  prefix?: string;
  metric: Metric;
}
