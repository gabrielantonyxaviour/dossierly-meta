import { letterDeadlineState } from "../../case/letter-state";
import type { CaseSnapshot } from "../../case/types";
import { ApiError } from "../../server/http";
import type { Finished } from "../finish";
import { resolverFor } from "../fixed-lines";
import type { ResolvedPage } from "../page-context";
import { routeFor } from "../registry/pages";
import { walkthroughById } from "../registry/walkthroughs";
import type { TurnInput, UiAction } from "../schema";
import type { TurnDeps } from "../turn";
import { offerMenu, type GuideState } from "./gate";
import { classifyAsk } from "./intent";
import { locationTarget } from "./location";
import { logRefusal } from "./refusal";
import { completedWalkthroughs } from "./progress";
import { reach, scopeFor } from "./scope";
import { stepContext } from "./step";

export async function prepareGuide(deps: TurnDeps, input: TurnInput, page: ResolvedPage | null, snap: CaseSnapshot) {
  const intent = classifyAsk(input);
  const scope = scopeFor(page, snap);
  const invalidEntity = !!input.page_context?.entity && !page?.entity;
  const state: GuideState = { intent, origin: input.origin, hasPage: !!page,
    completed: deps.sample ? new Set() : await completedWalkthroughs(deps.env, deps.accountId),
    actions: [], menu: null, refusals: invalidEntity ? ["not_in_case"] : [], entityRefused: invalidEntity };
  const resolve = resolverFor(input.locale);
  let early: Finished | undefined;
  let context = "";
  const reply = (key: string, actions: UiAction[] = [], title = "") => {
    early = { text: resolve(key).replace("{title}", title), blocks: [], refs: [], suggestions: state.menu ?? [],
      ui_actions: actions, trims: [] };
  };
  if (intent.kind === "where") {
    const target = locationTarget(input.text, resolve);
    if (invalidEntity) reply("line.not_in_case");
    else if (!page && input.origin === "sheet") reply("line.eye_off");
    else if (target) {
      const result = reach(target, scope, snap);
      if ("reason" in result) {
        logRefusal(deps.env, "point_at", { target: target.id }, result.reason);
        reply("line.cant_show");
      } else {
        const actions: UiAction[] = result.navigate ? [result.navigate] : [];
        reply(target.captionKey, [...actions, { type: "point", target: target.id }]);
      }
    } else context = "Call point_at for this question even if you already showed the place in an earlier turn.";
  } else if ("walkthrough" in intent) {
    const w = walkthroughById(intent.walkthrough);
    if (!w?.live) throw new ApiError(400, "Unknown walkthrough", "invalid");
    if (intent.kind === "step") {
      context = stepContext(w, intent.step, resolve);
      if (!context) throw new ApiError(400, "Unknown walkthrough step", "invalid");
    } else if (intent.kind === "how" || intent.route === "fill") {
      offerMenu(state, w);
      reply("line.routes_intro", [], resolve(w.titleKey));
    } else if (intent.route === "show") {
      const linked = page?.entity?.kind === "deadline"
        ? snap.deadlines.find(d => d.id === page.entity?.id)?.triggeredBy : undefined;
      const doc = page?.entity?.kind === "document" ? page.entity.id : linked || undefined;
      const status = doc && letterDeadlineState(snap, doc).state;
      if (invalidEntity) reply("line.not_in_case");
      else if (status === "counted") {
        const actions: UiAction[] = [];
        const route = routeFor("letter", { id: doc });
        if (linked && route) actions.push({ type: "navigate", page: "letter", route });
        actions.push({ type: "point", target: "letter.deadline_card" });
        reply("line.already_counted", actions);
      } else if (status === "no_rule") reply("line.no_period");
      else reply("line.starting_walkthrough", [{ type: "walkthrough", id: "count_deadline",
        ...(doc ? { document_id: doc } : {}) }]);
    } else context = "Ask only for missing answers: which letter if several await delivery, how it arrived, " +
      "and the actual calendar date. Then call count_deadline. Keep the conversation here.";
  }
  return { state, scope, context, early };
}
