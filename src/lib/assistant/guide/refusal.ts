import type { Env } from "../../server/env";
import { CASE_TABS, NAV_PAGES } from "../registry/pages";
import { TARGET_IDS } from "../registry/targets";
import { LIVE_WALKTHROUGH_IDS } from "../registry/walkthroughs";
import { toolError, type ToolOutcome } from "../tools/types";

export const REFUSALS = {
  schema: "Pass the requested fields.",
  target_unknown: "Use a target on this screen, or call app_guide for others.",
  target_not_on_page: "That field is hidden. Choose the route at letter.delivery.route first.",
  target_unavailable: "That control is unavailable for this item.",
  page_unknown: "Choose a page: " + NAV_PAGES.join(", "),
  tab_unknown: "Case tabs: " + CASE_TABS.join(", "),
  entity_unresolved: "Ask which case item the person means.",
  not_in_case: "That item is not in this case.",
  entity_refused_earlier: "Pass an explicit id from the case summary or stop.",
  route_choice_required: "The buttons are there. Let the person choose.",
  location_ask: "Use point_at to show the place.",
  chat_task_only: "Answer here without opening another page.",
  walkthrough_unknown: "Choose a live walkthrough: " + LIVE_WALKTHROUGH_IDS.join(", "),
  walkthrough_active: "Answer the step question. Move nothing.",
  already_counted: "This letter already has a counted deadline.",
  no_deadline_rule: "This letter states no usable period.",
  date_not_given: "Ask for the calendar date. Never infer a date from today or yesterday.",
  date_in_future: "Ask for the actual delivery date, today or earlier.",
  invalid_delivery: "Check how the letter arrived. Only tax letters can arrive through e-Urząd Skarbowy.",
} as const;
export type RefusalReason = keyof typeof REFUSALS;

const examples: Partial<Record<RefusalReason, object>> = {
  page_unknown: { page: "case" }, tab_unknown: { page: "case", tab: "documents" },
  entity_unresolved: { page: "letter", document_id: "doc_abc123" },
  entity_refused_earlier: { page: "letter", document_id: "doc_abc123" },
  walkthrough_unknown: { id: "count_deadline" }, location_ask: { target: "case.tab.documents" },
  target_not_on_page: { target: "letter.delivery.route" }, target_unknown: { topic: "letter" },
};

export function refuse(reason: RefusalReason, detail = "", example?: unknown): ToolOutcome {
  const message = `${reason}: ${REFUSALS[reason]} ${detail}`.trim();
  return { refusal: reason, stage: null, content: toolError(message, example ?? examples[reason] ?? {}) };
}

const keys = ["topic", "page", "tab", "target", "entity", "kind", "type", "id", "ref", "document_id",
  "deadline_id", "route", "done", "inbox", "date", "caption"];
const controls: Record<string, readonly string[]> = { target: TARGET_IDS, page: NAV_PAGES, tab: CASE_TABS };
export function logRefusal(env: Env, tool: string, args: unknown, reason: RefusalReason) {
  void env; // Same content-free stage format in local and Workers runtimes.
  const raw = args && typeof args === "object" ? args as Record<string, unknown> : {};
  const shape = (v: unknown) => v == null ? "missing" : typeof v === "object" ? "object"
    : typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? "id" : "text";
  const entity_shapes = Object.fromEntries(["entity", "id", "ref", "document_id", "deadline_id"]
    .map(k => [k, shape(raw[k])]));
  const controlIds = Object.fromEntries(Object.entries(controls)
    .filter(([k, allowed]) => typeof raw[k] === "string" && allowed.includes(raw[k] as string))
    .map(([k]) => [k, raw[k]]));
  const argKeys = Object.keys(raw).map(k => keys.includes(k) ? k : "field");
  // eslint-disable-next-line no-console -- Workers observability receives one content-free refusal per call.
  console.info("assistant_refused " + JSON.stringify({ tool, reason, keys: argKeys,
    ...controlIds, entity_shapes }));
}
