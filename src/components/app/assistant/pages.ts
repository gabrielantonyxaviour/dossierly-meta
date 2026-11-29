/* Which page id a route is: the registry the server checks against is the one source (lesson 37). */
export { pageForPath as routePage } from "@/lib/assistant/registry/pages";

/** Routes where Mila never appears: the call, the live counter and rehearsal, and the full chat page itself. */
export const NO_SHEET = ["/app/chat", "/app/call", "/app/counter/live", "/app/rehearse/live"];
export const noSheet = (path: string) => NO_SHEET.some((r) => path === r || path.startsWith(`${r}/`));

const PAGE_HREF: Record<string, string> = {
  home: "/app", case: "/app/case", people: "/app/people", look: "/app/look", stay: "/app/stay", plan: "/app/plan",
  settings: "/app/settings", notifications: "/app/notifications", help: "/app/help",
};

/** Where a chat started, as a link back: the item's own screen when there is one, else the page. */
export function hrefForOrigin(o: { page: string; entity?: { kind: string; id: string } }): string | null {
  const id = o.entity ? encodeURIComponent(o.entity.id) : "";
  if (o.entity?.kind === "document") return `/app/case/documents/${id}`;
  if (o.entity?.kind === "deadline") return `/app/case/deadlines/${id}`;
  if (o.entity?.kind === "stage") return `/app/residence/${id}`;
  return PAGE_HREF[o.page] ?? null;
}
