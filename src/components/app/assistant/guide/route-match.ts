import { NAV_ROUTE } from "@/lib/assistant/registry/pages";

const segment = /^[A-Za-z0-9_-]{1,64}$/;

function parts(place: string) {
  const [path, query] = place.split("#")[0].split("?");
  return { path, tab: new URLSearchParams(query).get("tab") };
}

/** Only the tab affects where a step is. Analytics, hashes and assistant flags do not. */
export function samePlace(a: string, b: string): boolean {
  const here = parts(a), there = parts(b);
  return here.path === there.path && here.tab === there.tab;
}

export function matchRoute(pattern: string, place: string): Record<string, string> | null {
  const want = parts(pattern), here = parts(place);
  const expected = want.path.split("/"), actual = here.path.split("/");
  if (expected.length !== actual.length || want.tab !== here.tab) return null;
  const params: Record<string, string> = {};
  for (const [i, part] of expected.entries()) {
    if (/^:[a-z]+$/.test(part) && segment.test(actual[i])) params[part.slice(1)] = actual[i];
    else if (part.startsWith(":") || part !== actual[i]) return null;
  }
  return params;
}

export function fillRoute(pattern: string, params: Record<string, string>): string | null {
  const route = pattern.replace(/:([a-z]+)/g, (_, name: string) => {
    const value = params[name];
    return value && segment.test(value) ? value : ":missing";
  });
  return NAV_ROUTE.test(route) ? route : null;
}

export const currentPlace = () => location.pathname + location.search;
