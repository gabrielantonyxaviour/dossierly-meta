import { HOLDER, personIdSchema } from "@/lib/people/identity";

let activePerson: string | undefined;
const listeners = new Set<() => void>();
export const getActivePerson = () => activePerson ?? HOLDER;

export function subscribePerson(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Selection belongs to this tab. Authentication changes return it to the holder. */
export function setActivePerson(id: string) {
  const next = personIdSchema.parse(id);
  if (next === activePerson) return;
  activePerson = next;
  listeners.forEach(listener => listener());
}

export function resetActivePerson() {
  if (activePerson === undefined) return;
  activePerson = undefined;
  listeners.forEach(listener => listener());
}

export function personHeaders(init?: HeadersInit) {
  const headers = new Headers(init);
  if (activePerson !== undefined && !headers.has("x-dossierly-person")) headers.set("x-dossierly-person", activePerson);
  return headers;
}

/** For case images, downloads and EventSource, where the browser sets the request headers. */
export function personUrl(path: string) {
  if (!/^\/api\//.test(path)) throw new Error("Expected a same-origin API path");
  if (activePerson === undefined) return path;
  const url = new URL(path, "https://dossierly.invalid");
  url.searchParams.set("person", activePerson);
  return url.pathname + url.search + url.hash;
}
