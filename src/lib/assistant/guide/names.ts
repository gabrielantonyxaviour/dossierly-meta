import { WALK_EN } from "../registry/labels";
import { WALKTHROUGHS } from "../registry/walkthroughs";

const normalize = (s: string) => s.toLowerCase().replace(/[_-]+/g, " ")
  .replace(/\b(?:my|your|a|the)\b/g, "").replace(/\s+/g, " ").trim();

export function walkthroughByName(name: string) {
  const last = normalize(name.split(".").at(-1) ?? "");
  const matches = WALKTHROUGHS.filter(w => w.live &&
    [w.id, WALK_EN[w.titleKey] ?? ""].some(alias => normalize(alias) === last));
  return matches.length === 1 ? matches[0] : undefined;
}
