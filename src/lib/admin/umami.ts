import type { Env } from "@/lib/server/env";

/*
 * Reads Dossierly's numbers from Larinova's self-hosted Umami with a view-only user (server side only).
 * The password is the Worker secret UMAMI_DOSSIERLY_READER; the token is cached per isolate.
 */
export const UMAMI_BASE = "https://analytics.larinova.com";
export const UMAMI_WEBSITE = "7340ee37-1b0f-4f4d-9022-ed59e4318a36";
const USERNAME = "dossierly-reader";
const TZ = "Europe/Warsaw";

type Fetch = typeof fetch;
let cached: { token: string; until: number } | null = null;

async function token(env: Env, f: Fetch): Promise<string | null> {
  if (cached && cached.until > Date.now()) return cached.token;
  const password = env.UMAMI_DOSSIERLY_READER;
  if (!password) return null;
  const r = await f(`${UMAMI_BASE}/api/auth/login`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: USERNAME, password }),
  });
  if (!r.ok) throw new Error(`umami login ${r.status}`);
  const j = (await r.json()) as { token?: string };
  if (!j.token) throw new Error("umami login: no token");
  cached = { token: j.token, until: Date.now() + 6 * 3600_000 };
  return j.token;
}

const num = (v: unknown): number =>
  typeof v === "number" ? v : v && typeof v === "object" && "value" in v ? Number((v as { value: unknown }).value) || 0 : 0;

type Point = { x: string; y: number };

export type UmamiReport = {
  configured: boolean;
  range: { startAt: number; endAt: number };
  stats?: { pageviews: number; visitors: number; visits: number; bounces: number; totaltime: number };
  daily?: { day: string; pageviews: number; visitors: number }[];
  events?: { name: string; count: number }[];
  pages?: { path: string; count: number }[];
};

export async function umamiReport(env: Env, days: number, f: Fetch = fetch, now = Date.now()): Promise<UmamiReport> {
  const endAt = now;
  const startAt = now - days * 86_400_000;
  const range = { startAt, endAt };
  const t = await token(env, f);
  if (!t) return { configured: false, range };
  const get = async <T>(path: string, q: Record<string, string>): Promise<T> => {
    const qs = new URLSearchParams({ startAt: String(startAt), endAt: String(endAt), ...q });
    const r = await f(`${UMAMI_BASE}/api/websites/${UMAMI_WEBSITE}/${path}?${qs}`, { headers: { authorization: `Bearer ${t}` } });
    if (r.status === 401) cached = null;
    if (!r.ok) throw new Error(`umami ${path} ${r.status}`);
    return (await r.json()) as T;
  };
  const [stats, series, events, pages] = await Promise.all([
    get<Record<string, unknown>>("stats", {}),
    get<{ pageviews?: Point[]; sessions?: Point[] }>("pageviews", { unit: "day", timezone: TZ }),
    get<Point[]>("metrics", { type: "event" }).catch(() => [] as Point[]),
    get<Point[]>("metrics", { type: "path" }).catch(() => get<Point[]>("metrics", { type: "url" })).catch(() => [] as Point[]),
  ]);
  const byDay = new Map<string, { day: string; pageviews: number; visitors: number }>();
  const slot = (x: string) => {
    const day = x.slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, { day, pageviews: 0, visitors: 0 });
    return byDay.get(day)!;
  };
  for (const p of series.pageviews ?? []) slot(p.x).pageviews += p.y;
  for (const p of series.sessions ?? []) slot(p.x).visitors += p.y;
  return {
    configured: true,
    range,
    stats: { pageviews: num(stats.pageviews), visitors: num(stats.visitors), visits: num(stats.visits),
      bounces: num(stats.bounces), totaltime: num(stats.totaltime) },
    daily: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
    events: events.map((e) => ({ name: e.x, count: e.y })).filter((e) => e.name !== "setup_check"),
    pages: pages.map((p) => ({ path: p.x, count: p.y })),
  };
}

/** For tests. */
export function resetUmamiCache() { cached = null; }
