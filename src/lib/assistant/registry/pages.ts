/*
 * The page registry, shared by the server and the client: page ids, the routes that map to them, the kind of
 * entity a page may publish, and message KEYS for each page's title and its three starter prompts. Keys only:
 * the copy lives in the messages (English values in labels.ts until they move there). No server-only imports.
 */

export const PAGE_IDS = [
  "home", "case", "letter", "deadline", "residence", "people", "look", "stay", "plan", "settings",
  "notifications", "help", "other",
] as const;
export type PageId = (typeof PAGE_IDS)[number];

export const ENTITY_KINDS = ["document", "deadline", "task", "appointment", "event", "stage"] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

export const CASE_TABS = ["timeline", "dates", "documents", "tasks"] as const;
export const NAV_PAGES = PAGE_IDS.filter(id => id !== "other");

export interface PageDef {
  tabs?: readonly string[];
  id: PageId;
  /** Route patterns under /app; `:x` matches one segment. Query and hash are ignored. */
  routes: readonly string[];
  /** The entity a screen on this page publishes, when it has one. */
  entity?: EntityKind;
  titleKey: `assistant.page.${PageId}`;
  promptKeys: readonly [`assistant.prompt.${PageId}.1`, `assistant.prompt.${PageId}.2`, `assistant.prompt.${PageId}.3`];
}

const def = (id: PageId, routes: readonly string[], entity?: EntityKind): PageDef => ({
  id, routes, ...(entity ? { entity } : {}), titleKey: `assistant.page.${id}`,
  promptKeys: [`assistant.prompt.${id}.1`, `assistant.prompt.${id}.2`, `assistant.prompt.${id}.3`],
});

export const PAGES: Record<PageId, PageDef> = {
  home: def("home", ["/app"]),
  case: { ...def("case", ["/app/case", "/app/case/review"]), tabs: CASE_TABS },
  letter: def("letter", ["/app/case/documents/:id"], "document"),
  deadline: def("deadline", ["/app/case/deadlines/:id"], "deadline"),
  residence: def("residence", ["/app/residence/:stage"], "stage"),
  people: def("people", ["/app/people"]),
  look: def("look", ["/app/look", "/app/letters"]),
  stay: def("stay", ["/app/stay"]),
  plan: def("plan", ["/app/plan"]),
  settings: def("settings", ["/app/settings", "/app/connections"]),
  notifications: def("notifications", ["/app/notifications"]),
  help: def("help", ["/app/help"]),
  other: def("other", []),
};

export const isPageId = (v: unknown): v is PageId =>
  typeof v === "string" && (PAGE_IDS as readonly string[]).includes(v);

const matches = (route: string, parts: string[]): boolean => {
  const want = route.split("/").filter(Boolean);
  return want.length === parts.length && want.every((seg, i) =>
    seg.startsWith(":") ? /^[A-Za-z0-9_-]{1,64}$/.test(parts[i]!) : seg === parts[i]);
};

/** The page id for a browser path such as "/app/case/documents/doc_1?tab=x". Anything unlisted is "other". */
export function pageForPath(path: string): PageId {
  const clean = path.split(/[?#]/)[0] ?? "";
  const parts = clean.split("/").filter(Boolean);
  for (const id of PAGE_IDS) {
    if (PAGES[id].routes.some((route) => matches(route, parts))) return id;
  }
  return "other";
}

export const NAV_ROUTE = /^\/app(\/[A-Za-z0-9_-]+)*(\?tab=(timeline|dates|documents|tasks))?$/;

export function routeFor(page: PageId, { tab, id }: { tab?: string; id?: string } = {}): string | null {
  const def = PAGES[page];
  let route = def.routes[0];
  if (!route || (tab !== undefined && !def.tabs?.includes(tab))) return null;
  if (def.entity) {
    if (!id || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null;
    route = route.replace(/:[a-z]+/, id);
  }
  return tab ? `${route}?tab=${tab}` : route;
}
