import "./assistant-nolive";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as overview } from "@/app/api/admin/overview/route";
import { GET as usage } from "@/app/api/admin/usage/route";
import { DAY_MS } from "@/lib/admin/reporting";
import { emailAccount } from "@/lib/server/email-accounts";
import * as runtime from "@/lib/server/env";
import { freshLocalEnv } from "@/lib/server/local";
import { sessionCookie } from "@/lib/server/session";

const now = Date.UTC(2026, 10, 22, 10);
let env: runtime.Env;
let id: string, cookie: string;
let seq = 0;
const request = (days = 7) => new Request("http://localhost:3000/api/admin/usage?days=" + days, { headers: { cookie } });
async function run(user: string | null, daysAgo: number, micro: number, feature: string, provider: string | null) {
  await env.DB.prepare(`INSERT INTO runs (id,user_id,ts,feature,provider,model,ms,tokens_in,tokens_out,cost_micro,ran_on)
    VALUES (?,?,?,?,?,'sonnet',1,20,3,?,'cloud')`)
    .bind("run" + ++seq, user, now - daysAgo * DAY_MS, feature, provider, micro).run();
}
async function grant(account: string, plan: string, source: string, end = now + DAY_MS) {
  const key = "ent" + ++seq;
  await env.DB.prepare(`INSERT INTO entitlements (id, user_id, purchase_id, plan, people_limit, starts_at, expires_at, source)
    VALUES (?,?,?,?,1,?,?,?)`).bind(key, account, key, plan, now - DAY_MS, end, source).run();
}
beforeEach(async () => {
  vi.useFakeTimers().setSystemTime(now);
  env = freshLocalEnv({ ADMIN_EMAILS: "support@example.org" });
  vi.spyOn(runtime, "getEnv").mockReturnValue(env);
  id = await emailAccount(env, "support@example.org", null, now);
  cookie = await sessionCookie(id, env);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

it("aggregates all runs, ranks account spend and computes monthly usage independently of the reporting window", async () => {
  const trial = await emailAccount(env, "anna@example.org", null, now);
  await grant(trial, "household_year", "trial");
  await run(id, 0, 100_000, "assistant", "anthropic");
  await run(id, 1, 50_000, "letter", null);
  await run(trial, 4, 200_000, "assistant", "anthropic");
  await run(null, 2, 10_000, "letter", null);
  await run(id, 12, 250_000, "letter", null);
  await run(id, 40, 600_000, "letter", null);
  const data = await (await usage(request())).json();
  expect(data.totals).toEqual({ usd: 0.36, calls: 4, tokensIn: 80, tokensOut: 12 });
  expect(data.daily).toHaveLength(7);
  expect(data.daily.at(-1)).toEqual({ day: "2026-11-22", usd: 0.1, calls: 1 });
  expect(data.byFeature).toEqual([{ feature: "assistant", usd: 0.3, calls: 2 }, { feature: "letter", usd: 0.06, calls: 2 }]);
  expect(data.byProvider).toEqual([{ provider: "anthropic", usd: 0.3, calls: 2 }, { provider: "sonnet", usd: 0.06, calls: 2 }]);
  expect(data.users).toEqual([
    { accountId: trial, email: "anna@example.org", plan: "trial", usd: 0.2, calls: 1, tokens: 23,
      lastAt: now - 4 * DAY_MS, monthUsd: 0.2, capUsd: 1, pctOfCap: 20 },
    { accountId: id, email: "support@example.org", plan: "free", usd: 0.15, calls: 2, tokens: 46,
      lastAt: now, monthUsd: 0.4, capUsd: 0.5, pctOfCap: 80 },
  ]);
  expect((await usage(request(13))).status).toBe(400);
  expect((await (await usage(request(90))).json()).totals.calls).toBe(6);
});

it("counts plans with billing precedence and reports paid PLN, refunds, support, UTC spend and daily signups", async () => {
  for (const [account, kind, days] of [["legacy", "case_pass", 8], ["judge", "judge", 60],
    ["house", "free", 3], ["expired", "free", 65], ["trial", "free", 2]] as const) {
    await env.DB.prepare("INSERT INTO users (id,created_at,plan_kind) VALUES (?,?,?)")
      .bind(account, now - days * DAY_MS, kind).run();
  }
  await grant("house", "household_year", "trial");
  await grant("house", "household_year", "whitelist");
  await grant("expired", "household_year", "trial", now);
  await grant("trial", "household_year", "trial");
  for (const [status, amount, days] of [["succeeded", 1425, 0], ["succeeded", 1200, 40], ["refunded", 200, 1],
    ["pending", 400, 1]] as const) {
    await env.DB.prepare(`INSERT INTO purchases
      (id,user_id,plan,base_grosz,amount_grosz,status,reserved_until,created_at,paid_at)
      VALUES (?,?,'one_case',2000,?,?,0,?,?)`).bind("p" + ++seq, id, amount, status, now, now - days * DAY_MS).run();
  }
  await run(id, 0, 10_000, "assistant", null);
  await run(id, 3, 20_000, "assistant", null);
  await run(id, 10, 80_000, "assistant", null);
  await env.DB.prepare(`INSERT INTO support_threads (id,user_id,status,created_at,updated_at,admin_unread)
    VALUES ('s',?,'open',?,?,2)`).bind(id, now, now).run();
  const data = await (await overview(request())).json();
  expect(data).toMatchObject({ users: { total: 6, new7d: 3, new30d: 4 },
    plans: { free: 2, one_case: 2, trial: 1, household_year: 1 }, trialsActive: 2,
    purchases: { paidCount: 2, paidPln: 26.25, refundedCount: 1, last30dPln: 14.25 },
    ai: { todayUsd: 0.01, d7Usd: 0.03, d30Usd: 0.11 }, support: { open: 1, unreadForAdmins: 2 } });
  expect(data.signupsDaily).toHaveLength(30);
  expect(data.signupsDaily.at(-1)).toEqual({ day: "2026-11-22", count: 1 });
});
