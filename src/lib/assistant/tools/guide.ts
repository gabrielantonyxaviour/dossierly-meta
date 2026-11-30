import { z } from "zod";
import { letterDeadlineState } from "../../case/letter-state";
import { fixedLine } from "../fixed-lines";
import { preGate } from "../guide/gate";
import { entityHint, recordId } from "../guide/hints";
import { walkthroughByName } from "../guide/names";
import { refuse } from "../guide/refusal";
import { destination, onPage, reach } from "../guide/scope";
import { modelText } from "../model-data";
import { CASE_TABS, NAV_PAGES, PAGES } from "../registry/pages";
import { TARGET_IDS, TARGETS } from "../registry/targets";
import { WALKTHROUGHS } from "../registry/walkthroughs";
import type { UiAction } from "../schema";
import { fit } from "./fit";
import type { ToolCtx, ToolOutcome } from "./types";

export const appArgs = z.object({ topic: z.string().max(80).optional() });
export const pointArgs = z.object({ target: z.string().max(80).regex(/^[a-z_]+(\.[a-z_]+)*$/),
  entity: entityHint.optional() });
export const navArgs = z.object({ page: z.enum(NAV_PAGES), tab: z.enum(CASE_TABS).optional(),
  entity: entityHint.optional() });
export const startArgs = z.object({ id: z.string().min(1).max(80), document_id: recordId.optional() });
const live = TARGETS.filter(t => t.since === "s2");

export function appGuide(raw: unknown, ctx: ToolCtx): ToolOutcome {
  const topic = appArgs.safeParse(raw).data?.topic?.toLowerCase().trim();
  const label = (k: string) => fixedLine(k, ctx.locale);
  const ids = NAV_PAGES.filter(id => {
    if (!topic) return id === ctx.scope.page;
    const names = [id, label(PAGES[id].titleKey), ...live.filter(t => t.page === id ||
      (id === ctx.scope.page && t.page === "app")).flatMap(t => [t.id, label(t.captionKey)])];
    return names.some(s => s.toLowerCase().includes(topic));
  });
  const pages = ids.slice(0, 6).map(id => ({ id, title: label(PAGES[id].titleKey),
    targets: live.filter(t => t.page === id || t.page === "app").map(t => ({
      id: t.id, label: label(t.captionKey), on_page: onPage(t, ctx.scope),
      reachable: !("reason" in reach(t, ctx.scope, ctx.snapshot)),
    })) }));
  const walkthroughs = WALKTHROUGHS.filter(w => w.live).map(w => ({ id: w.id, title: label(w.titleKey),
    completed: ctx.guide.completed.has(w.id) }));
  return { content: fit({ here: ctx.scope.page, pages, walkthroughs }), stage: "stage.finding_place" };
}

const success = (actions: UiAction[], label?: string): ToolOutcome => ({
  content: JSON.stringify({ actions, label }), actions, stage: "stage.finding_place",
});

function unavailable(result: Extract<ReturnType<typeof destination>, { reason: string }>, ctx: ToolCtx) {
  const candidates = result.candidates?.map(c => `#${c.id} "${modelText(c.title, ctx.masker, 80)}"`);
  return refuse(result.reason, candidates?.join(", ") || result.detail);
}

export function pointAt(raw: unknown, ctx: ToolCtx): ToolOutcome {
  const input = pointArgs.safeParse(raw);
  const reason = preGate("point_at", ctx.guide, undefined, !!input.data?.entity?.id);
  if (reason) return refuse(reason);
  if (!input.success) return refuse("schema", "Pass a registered target.", { target: "case.tab.documents" });
  const target = live.find(t => t.id === input.data.target);
  const seen = live.filter(t => onPage(t, ctx.scope)).map(t => t.id).join(", ");
  if (!target) return refuse("target_unknown", `On this screen: ${seen || "none"}.`);
  const result = reach(target, ctx.scope, ctx.snapshot, input.data.entity);
  if ("reason" in result) return result.reason === "target_not_on_page"
    ? refuse(result.reason, `On this screen: ${seen || "none"}.`) : unavailable(result, ctx);
  const id = TARGET_IDS.find(id => id === target.id)!;
  return success([...(result.navigate ? [result.navigate] : []), { type: "point", target: id }],
    fixedLine(target.captionKey, ctx.locale));
}

export function navigateTo(raw: unknown, ctx: ToolCtx): ToolOutcome {
  const input = navArgs.safeParse(raw);
  const reason = preGate("navigate", ctx.guide, undefined, !!input.data?.entity?.id);
  if (reason) return refuse(reason);
  if (!input.success) {
    if (input.error.issues.some(i => i.path[0] === "page" && i.code === "invalid_value"))
      return refuse("page_unknown");
    if (input.error.issues.some(i => i.path[0] === "tab")) return refuse("tab_unknown");
    return refuse("schema", "Choose a page and optionally a case item.", { page: "case", tab: "documents" });
  }
  const { page, tab, entity } = input.data;
  if (tab && !PAGES[page].tabs?.includes(tab)) return refuse("tab_unknown");
  const dest = destination(page, ctx.scope, ctx.snapshot, tab, entity);
  if ("reason" in dest) return unavailable(dest, ctx);
  return success([{ type: "navigate", page, route: dest.route }], fixedLine(PAGES[page].titleKey, ctx.locale));
}

export function startWalkthrough(raw: unknown, ctx: ToolCtx): ToolOutcome {
  const input = startArgs.safeParse(raw);
  const w = input.success && walkthroughByName(input.data.id);
  const reason = preGate("start_walkthrough", ctx.guide, w || undefined, !!input.data?.document_id);
  if (!input.success && reason === "walkthrough_unknown") return refuse("schema", "", { id: "count_deadline" });
  if (reason) return refuse(reason);
  const doc = input.data?.document_id ?? (ctx.scope.entity?.kind === "document" ? ctx.scope.entity.id : undefined);
  if (doc) {
    if (!ctx.snapshot.documents.some(d => d.id === doc)) return refuse("not_in_case");
    const state = letterDeadlineState(ctx.snapshot, doc);
    if (state.state === "counted") {
      const dl = ctx.snapshot.deadlines.find(d => d.id === state.deadlineId)!;
      return refuse("already_counted", `#${dl.id} ${ctx.ledger.tagDate(dl.dueDate, { kind: "deadline", id: dl.id })}`);
    }
    if (state.state !== "needs_delivery") return refuse("no_deadline_rule");
  }
  return success([{ type: "walkthrough", id: "count_deadline", ...(doc ? { document_id: doc } : {}) }]);
}
