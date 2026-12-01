/* Every number the assistant is held to, in one place (docs/agent-design.md 4.1, 4.4, 4.6, 4.7). */

export const TURN = {
  maxTextChars: 4000,
  maxBodyBytes: 256 * 1024,
  maxRounds: 6,
  maxCallsPerRound: 4,
  maxCallsPerTurn: 8,
  maxOutputTokens: 1500,
  callTimeoutMs: 25_000,
  maxToolResultBytes: 24 * 1024,
  historyMessages: 30,
  maxTargets: 40,
  maxRows: 25,
  maxSuggestions: 3,
} as const;

export const CHAT = {
  maxThreadsPerPerson: 200,
  maxMessagesPerThread: 400,
  pageSize: 50,
  maxTitleChars: 120,
  maxSearchChars: 80,
} as const;

export type AssistantPlan = "free" | "trial" | "one_case" | "household_year";

/** Defaults from 4.7. The numbers are pricing, so they are Gabriel's to confirm; nothing public changes until then. */
export const ALLOWANCE: Record<AssistantPlan, { questionsPerDay: number; burstPerMinute: number }> = {
  free: { questionsPerDay: 10, burstPerMinute: 6 },
  /** A 3-day trial: every feature, a nominal cap (Gabriel, 1 Dec 2026). */
  trial: { questionsPerDay: 40, burstPerMinute: 10 },
  one_case: { questionsPerDay: 60, burstPerMinute: 12 },
  household_year: { questionsPerDay: 120, burstPerMinute: 12 },
};

/** Mila's model spend is also capped on its own so chat cannot starve letter reading. */
export const ASSISTANT_DAILY_USD_CAP_DEFAULT = 1.5;

/** The judge plan behaves like One case; a trial has its own allowance whatever plan it unlocks. */
export function planOf(kind: string | undefined, trial = false): AssistantPlan {
  if (trial && kind !== "judge") return "trial";
  return kind === "household_year" ? "household_year" : kind === "one_case" || kind === "judge" ? "one_case" : "free";
}
