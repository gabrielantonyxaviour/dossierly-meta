import { call } from "@/lib/client/api";

/* Client calls for the admin console. Every route re-checks the admin on the server. */

export type Plan = "free" | "trial" | "one_case" | "household_year";

export type Overview = {
  users: { total: number; new7d: number; new30d: number };
  plans: Record<Plan, number>;
  trialsActive: number;
  purchases: { paidCount: number; paidPln: number; refundedCount: number; last30dPln: number };
  ai: { todayUsd: number; d7Usd: number; d30Usd: number };
  support: { open: number; unreadForAdmins: number };
  signupsDaily: { day: string; count: number }[];
};

export type SupportHours = { days: number[]; start: string; end: string; tz: string };
export type Settings = { supportHours: SupportHours; aiCapsUsdPerMonth: Record<Plan, number> };

export type ThreadStatus = "open" | "answered" | "closed";
export type ThreadSummary = {
  id: string; email: string | null; plan: Plan; status: ThreadStatus; preview: string;
  messageCount: number; adminUnread: number; createdAt: number; updatedAt: number;
};
export type SupportMessage = { id: string; author: "user" | "admin"; adminEmail?: string | null; body: string; createdAt: number };
export type Thread = ThreadSummary & { messages: SupportMessage[] };

export type UsageUser = {
  accountId: string; email: string | null; plan: Plan; usd: number; calls: number; tokens: number;
  lastAt: number | null; monthUsd: number; capUsd: number; pctOfCap: number;
};
export type Usage = {
  totals: { usd: number; calls: number; tokensIn: number; tokensOut: number };
  daily: { day: string; usd: number; calls: number }[];
  byFeature: { feature: string; usd: number; calls: number }[];
  byProvider: { provider: string; usd: number; calls: number }[];
  users: UsageUser[];
};

export type Analytics = {
  configured: boolean;
  range: { startAt: number; endAt: number };
  stats?: { pageviews: number; visitors: number; visits: number; bounces: number; totaltime: number };
  daily?: { day: string; pageviews: number; visitors: number }[];
  events?: { name: string; count: number }[];
  pages?: { path: string; count: number }[];
};

const json = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) });

export const consoleApi = {
  overview: () => call<Overview>("/api/admin/overview"),
  settings: () => call<Settings>("/api/admin/settings"),
  saveSettings: (patch: Partial<Settings>) => call<Settings>("/api/admin/settings", json("POST", patch)),
  threads: (status: ThreadStatus | "all") => call<{ threads: ThreadSummary[] }>(`/api/admin/support?status=${status}`),
  thread: (id: string) => call<Thread>(`/api/admin/support/${encodeURIComponent(id)}`),
  reply: (id: string, body: string) => call<Thread>(`/api/admin/support/${encodeURIComponent(id)}`, json("POST", { action: "reply", body })),
  setStatus: (id: string, action: "close" | "reopen") =>
    call<Thread>(`/api/admin/support/${encodeURIComponent(id)}`, json("POST", { action })),
  usage: (days: 7 | 30 | 90) => call<Usage>(`/api/admin/usage?days=${days}`),
  analytics: (days: 7 | 30 | 90) => call<Analytics>(`/api/admin/analytics?days=${days}`),
};

export const PLAN_LABEL: Record<Plan, string> = {
  free: "Free", trial: "Trial", one_case: "One case", household_year: "Household year",
};

export const usd = (n: number) => (n < 1 && n > 0 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`);
export const zl = (n: number) => `${new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 }).format(n)} zł`;
export const count = (n: number) => new Intl.NumberFormat("en-GB").format(n);
export const when = (ms: number | null) =>
  ms ? new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
export const shortDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
