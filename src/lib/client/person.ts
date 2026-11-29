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

const STORE_KEY = "dossierly:person";

/** Restores this tab's selection after a reload (sessionStorage, per tab). Storage may be blocked: then it is "me". */
export function restoreActivePerson() {
  try {
    const saved = sessionStorage.getItem(STORE_KEY);
    if (saved && personIdSchema.safeParse(saved).success && saved !== HOLDER) setActivePerson(saved);
  } catch { /* storage blocked */ }
}

/** Persists every change of selection for this tab. */
export function persistActivePerson() {
  return subscribePerson(() => {
    try {
      if (activePerson === undefined || activePerson === HOLDER) sessionStorage.removeItem(STORE_KEY);
      else sessionStorage.setItem(STORE_KEY, activePerson);
    } catch { /* storage blocked */ }
  });
}

let installed = false;
/**
 * Every same-origin /api request from this tab carries the selected person, so screens that call fetch directly
 * act on the case the person chose. A 403 not_your_person (the person was removed) falls back to the holder.
 */
export function installPersonFetch() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const base = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = url.startsWith(location.origin) ? url.slice(location.origin.length) : url;
    if (activePerson === undefined || !path.startsWith("/api/")) return base(input, init);
    const headers = personHeaders(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const res = await base(input, { ...init, headers });
    if (res.status === 403) {
      const body = await res.clone().json().catch(() => null) as { code?: string } | null;
      if (body?.code === "not_your_person") resetActivePerson();
    }
    return res;
  };
}
