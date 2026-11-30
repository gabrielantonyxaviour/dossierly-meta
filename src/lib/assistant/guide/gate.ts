import { LIVE_DRAFT_KINDS, LIVE_WALKTHROUGH_IDS, type Walkthrough } from "../registry/walkthroughs";
import type { RouteChoice, Suggestion, UiAction } from "../schema";
import type { Intent } from "./intent";
import type { RefusalReason } from "./refusal";

export interface GuideState {
  intent: Intent;
  origin: "page" | "sheet";
  hasPage: boolean;
  completed: Set<string>;
  menu: Suggestion[] | null;
  actions: UiAction[];
  refusals: RefusalReason[];
  entityRefused: boolean;
}

export function offerMenu(state: GuideState, w: Walkthrough) {
  const walkthrough = LIVE_WALKTHROUGH_IDS.find(id => id === w.id);
  if (!walkthrough) return;
  const fill = !!w.draft_kind && LIVE_DRAFT_KINDS.includes(w.draft_kind);
  const routes: RouteChoice[] = [];
  if (!fill || !state.completed.has(w.id)) routes.push("tell");
  if (fill) routes.push("fill");
  routes.push("show");
  state.actions = [];
  state.menu = routes.map(route => ({ key: `assistant.suggest.route_${route}`,
    action: { type: "route", walkthrough, route } }));
}

export function preGate(tool: string, state: GuideState, w?: Walkthrough, explicitId = false): RefusalReason | null {
  if (!["point_at", "navigate", "start_walkthrough", "draft_start"].includes(tool)) return null;
  const { intent } = state;
  if (intent.kind === "step") return "walkthrough_active";
  if (state.menu) return "route_choice_required";
  if (tool === "start_walkthrough") {
    if (intent.kind === "where") return "location_ask";
    if (!w) return "walkthrough_unknown";
    if (!(intent.kind === "chosen" && intent.route === "show")) {
      offerMenu(state, w);
      return "route_choice_required";
    }
  }
  if (state.origin === "page" && intent.kind !== "where" && !(intent.kind === "chosen" && intent.route === "show"))
    return "chat_task_only";
  if (state.entityRefused && !explicitId) return "entity_refused_earlier";
  return null;
}
