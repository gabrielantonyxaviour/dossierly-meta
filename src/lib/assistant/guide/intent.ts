import { matchesAny } from "../guards/phrases";
import { walkthroughById } from "../registry/walkthroughs";
import type { RouteChoice, TurnInput } from "../schema";

export type Intent = { kind: "where" } | { kind: "plain" } | { kind: "how"; walkthrough: string }
  | { kind: "chosen"; walkthrough: string; route: RouteChoice } | { kind: "step"; walkthrough: string; step: string };

export const isLocationAsk = (text: string) => matchesAny(text, "where");
export function matchWalkthrough(text: string) {
  if (matchesAny(text, "jobCountDeadline")) return walkthroughById("count_deadline");
  if (matchesAny(text, "jobAnswerSummons")) return walkthroughById("answer_summons");
}

export function classifyAsk(input: TurnInput): Intent {
  if (input.walkthrough) return { kind: "step", walkthrough: input.walkthrough.id, step: input.walkthrough.step };
  if (input.route_choice) return { kind: "chosen", ...input.route_choice };
  if (isLocationAsk(input.text)) return { kind: "where" };
  const job = matchWalkthrough(input.text);
  if (!job?.live) return { kind: "plain" };
  if (matchesAny(input.text, "choseShow")) return { kind: "chosen", walkthrough: job.id, route: "show" };
  if (matchesAny(input.text, "choseTell")) return { kind: "chosen", walkthrough: job.id, route: "tell" };
  return matchesAny(input.text, "how") ? { kind: "how", walkthrough: job.id } : { kind: "plain" };
}
