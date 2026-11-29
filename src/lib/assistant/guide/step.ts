import { fixedLine, type LineResolver } from "../fixed-lines";
import { targetById } from "../registry/targets";
import type { Walkthrough } from "../registry/walkthroughs";

export function stepLine(w: Walkthrough, stepId: string, resolve: LineResolver) {
  const step = w.steps.find(s => s.id === stepId);
  return step ? resolve(step.sayKey) : "";
}

export function stepContext(w: Walkthrough, stepId: string, resolve: LineResolver = k => fixedLine(k, "en")) {
  const step = w.steps.find(s => s.id === stepId);
  if (!step) return "";
  const labels = w.steps.flatMap(s => {
    const target = s.target && targetById(s.target);
    return target && target.field && s.page === step.page ? [resolve(target.captionKey)] : [];
  });
  return [`Current instruction: ${resolve(step.sayKey)}`, `Registered fields: ${labels.join(", ")}.`,
    "Answer just this step in one to three sentences. Keep the current step and leave the page in place."].join("\n");
}
