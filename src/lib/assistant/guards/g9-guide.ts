import type { LineResolver } from "../fixed-lines";
import type { GuideState } from "../guide/gate";
import { stepLine } from "../guide/step";
import { walkthroughById } from "../registry/walkthroughs";
import { matchesAny } from "./phrases";
import { splitReply } from "./sentences";

export function applyG9(text: string, state: GuideState, resolve: LineResolver): string {
  if (state.refusals.includes("not_in_case") && !state.actions.length) return resolve("line.not_in_case");
  const { intent } = state;
  if (intent.kind === "step") {
    const sentences = splitReply(text).flat();
    if (!sentences.length || sentences.every(s => matchesAny(s, "pointerOnly")))
      return stepLine(walkthroughById(intent.walkthrough)!, intent.step, resolve);
    return sentences.slice(0, 3).join(" ");
  }
  if (intent.kind === "where" && state.refusals.length && !state.actions.some(a => a.type === "point"))
    return resolve(state.origin === "sheet" && !state.hasPage ? "line.eye_off" : "line.cant_show");
  return text;
}
