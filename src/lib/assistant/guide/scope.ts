import { letterDeadlineState } from "../../case/letter-state";
import { RESIDENCE_STAGES, type CaseSnapshot } from "../../case/types";
import type { ResolvedPage } from "../page-context";
import { PAGES, routeFor, type EntityKind, type PageId } from "../registry/pages";
import type { TargetDef } from "../registry/targets";
import type { UiAction } from "../schema";
import type { EntityHint } from "./hints";
import type { RefusalReason } from "./refusal";

type Entity = { kind: EntityKind; id: string };
export interface GuideScope {
  page: PageId | null;
  tab?: string;
  entity: Entity | null;
  targets?: Set<string>;
  selected?: Entity;
}
type Failure = { reason: RefusalReason; detail?: string; candidates?: { id: string; title: string }[] };
type Destination = { page: Exclude<PageId, "other">; route: string; entity?: Entity };

export function scopeFor(page: ResolvedPage | null, snapshot: CaseSnapshot): GuideScope {
  const current = page?.entity;
  const deadline = current?.kind === "deadline" && snapshot.deadlines.find(d => d.id === current.id);
  const selected = deadline && deadline.triggeredBy && snapshot.documents.some(d => d.id === deadline.triggeredBy)
    ? { kind: "document" as const, id: deadline.triggeredBy } : undefined;
  return { page: page?.page ?? null, entity: current ?? null, selected,
    targets: page?.targets && new Set(page.targets) };
}

export function onPage(t: TargetDef, scope: GuideScope) {
  if (!scope.page || (t.page !== "app" && t.page !== scope.page)) return false;
  if (scope.targets) return scope.targets.has(t.id);
  return !t.conditional && (!t.tab || t.tab === scope.tab);
}

function resolveEntity(kind: EntityKind, scope: GuideScope, snap: CaseSnapshot, hint?: EntityHint): Entity | Failure {
  const primary = hint?.id ? { id: hint.id, kind: hint.kind ?? kind } : undefined;
  if (hint && !hint.id) return { reason: "entity_unresolved" };
  const source = primary ?? (scope.entity?.kind === kind ? scope.entity : undefined)
    ?? (scope.selected?.kind === kind ? scope.selected : undefined) ?? scope.entity ?? scope.selected;
  if (kind === "stage") {
    const id = source?.id;
    return id && source.kind === kind && RESIDENCE_STAGES.some(s => s === id) ? { kind, id }
      : { reason: primary ? "not_in_case" : "entity_unresolved" };
  }
  const items = kind === "document" ? snap.documents : snap.deadlines;
  if (source?.kind === kind) return items.some(r => r.id === source.id) ? source : { reason: "not_in_case" };
  if (source?.kind === "deadline" && kind === "document") {
    const deadline = snap.deadlines.find(d => d.id === source.id);
    if (!deadline) return { reason: "not_in_case" };
    if (deadline.triggeredBy && snap.documents.some(d => d.id === deadline.triggeredBy))
      return { kind, id: deadline.triggeredBy };
    return { reason: "entity_unresolved" };
  }
  let candidates;
  if (kind === "deadline" && source?.kind === "document") {
    if (!snap.documents.some(d => d.id === source.id)) return { reason: "not_in_case" };
    candidates = snap.deadlines.filter(d => d.triggeredBy === source.id);
  } else if (primary) return { reason: "not_in_case" };
  else candidates = kind === "document"
    ? snap.documents.filter(d => letterDeadlineState(snap, d.id).state === "needs_delivery") : snap.deadlines;
  return candidates.length === 1 ? { kind, id: candidates[0]!.id }
    : { reason: "entity_unresolved", candidates: candidates.slice(0, 5) };
}

export function destination(page: Exclude<PageId, "other">, scope: GuideScope, snap: CaseSnapshot,
  tab?: string, hint?: EntityHint): Destination | Failure {
  const kind = PAGES[page].entity;
  if (hint && !kind) return { reason: "entity_unresolved" };
  const entity = kind && resolveEntity(kind, scope, snap, hint);
  if (entity && "reason" in entity) return entity;
  const route = routeFor(page, { tab, id: entity?.id });
  return route ? { page, route, entity } : { reason: "tab_unknown" };
}

export function reach(t: TargetDef, scope: GuideScope, snap: CaseSnapshot, hint?: EntityHint):
  { navigate?: Extract<UiAction, { type: "navigate" }> } | Failure {
  if (t.page === "app") return onPage(t, scope) && !hint ? {} : { reason: "target_not_on_page" };
  if (t.page === "other") return { reason: "target_unavailable" };
  const dest = destination(t.page, scope, snap, t.tab, hint);
  if ("reason" in dest) return dest;
  const doc = dest.entity?.kind === "document" && snap.documents.find(d => d.id === dest.entity?.id);
  if (doc && t.when) {
    const { state } = letterDeadlineState(snap, doc.id);
    const readable = doc.status === "have" && !!doc.fileKey && ["letter", "upo"].includes(doc.kind);
    const visible = t.when === "readable" ? readable
      : state === (t.when === "has_deadline" ? "counted" : "needs_delivery");
    if (!visible) return { reason: "target_unavailable", detail: t.when === "readable" ? "No readable stored file."
      : state === "counted" ? "Already counted. Use letter.deadline_card." : "No matching deadline or period." };
  }
  const same = dest.page === scope.page && (!dest.entity || dest.entity.id === scope.entity?.id);
  if (same && onPage(t, scope)) return {};
  if (t.conditional || (same && !t.tab && scope.targets)) return { reason: "target_not_on_page" };
  return { navigate: { type: "navigate", page: dest.page, route: dest.route } };
}

export function advanceScope(scope: GuideScope, actions: UiAction[]) {
  for (const action of actions) {
    if (action.type !== "navigate") continue;
    const url = new URL(action.route, "https://app.invalid");
    const kind = PAGES[action.page].entity;
    scope.page = action.page;
    scope.tab = url.searchParams.get("tab") ?? undefined;
    scope.entity = kind ? { kind, id: url.pathname.split("/").at(-1)! } : null;
    if (scope.entity) scope.selected = scope.entity;
    scope.targets = undefined;
  }
}
