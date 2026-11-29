/*
 * The page a question was asked on. The browser sends ids only (page, entity kind and id, visible targets and
 * rows); nothing the person sees leaves it. The server re-reads the entity from THIS person's snapshot: an id that
 * is not in this case, or that belongs to another case, gives the same empty answer as an id that never existed.
 */
import { RESIDENCE_STAGES, type CaseSnapshot } from "../case/types";
import { TARGET_IDS } from "./registry/targets";
import { TURN } from "./limits";
import type { PageContext, OriginPage } from "./schema";
import { PAGES, type EntityKind, type PageId } from "./registry/pages";

export interface ResolvedEntity {
  kind: EntityKind;
  id: string;
  title: string;
}
export interface ResolvedPage {
  page: PageId;
  /** Null when the page publishes none, or the id is not in this case (indistinguishable on purpose). */
  entity: ResolvedEntity | null;
  /** Ids the client says are on screen, kept only if they are plain ids. Never trusted for anything. */
  targets?: string[];
  /** Row ids kept only when they exist in this person's case. */
  rows: string[];
}

const COLLECTION_OF: Record<
  Exclude<EntityKind, "stage">,
  "documents" | "deadlines" | "tasks" | "appointments" | "events"
> = {
  document: "documents",
  deadline: "deadlines",
  task: "tasks",
  appointment: "appointments",
  event: "events",
};
const targetIds = new Set<string>(TARGET_IDS);

function entityTitle(row: Record<string, unknown>): string {
  return String(row.title ?? row.summary ?? row.id);
}

export function resolvePage(ctx: PageContext | undefined, snapshot: CaseSnapshot): ResolvedPage | null {
  if (!ctx) return null;
  const def = PAGES[ctx.page];
  let entity: ResolvedEntity | null = null;
  if (ctx.entity && def.entity === ctx.entity.kind) {
    const { kind, id } = ctx.entity;
    if (kind === "stage") {
      if ((RESIDENCE_STAGES as readonly string[]).includes(id)) entity = { kind, id, title: id };
    } else {
      const row = (snapshot[COLLECTION_OF[kind]] as unknown as Array<Record<string, unknown>>).find(
        (r) => r.id === id,
      );
      if (row) entity = { kind, id, title: entityTitle(row) };
    }
  }
  const known = new Set(
    [
      ...snapshot.documents,
      ...snapshot.deadlines,
      ...snapshot.tasks,
      ...snapshot.events,
      ...snapshot.appointments,
    ].map((r) => r.id),
  );
  return {
    page: ctx.page,
    entity,
    targets: ctx.targets?.filter((t) => targetIds.has(t)).slice(0, TURN.maxTargets),
    rows: (ctx.rows ?? []).filter((r) => known.has(r)).slice(0, TURN.maxRows),
  };
}

/** What a saved chat remembers about where it started: the page, its entity and a label built here. */
export function originPageFor(ctx: PageContext | undefined, snapshot: CaseSnapshot): OriginPage | null {
  const page = resolvePage(ctx, snapshot);
  if (!page) return null;
  const { entity } = page;
  if (!entity) return { page: page.page };
  return {
    page: page.page,
    entity: { kind: entity.kind, id: entity.id },
    ...(entity.kind === "event" || entity.kind === "stage" ? {} : { label: entity.title.slice(0, 200) }),
  };
}
