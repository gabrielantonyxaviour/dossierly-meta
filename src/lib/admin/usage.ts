import { z } from "zod";
import type { AssistantPlan } from "@/lib/assistant/limits";
import type { Env } from "@/lib/server/env";
import { accountPlanSql, calendarDays, DAY_MS, utcDayStart, utcMonthStart } from "./reporting";
import { getSettings } from "./settings";

export const usageDays = z.enum(["7", "30", "90"]).transform(Number);
type Totals = { usd: number; calls: number; tokensIn: number; tokensOut: number };
type Counts = Pick<Totals, "usd" | "calls">;
type User = Counts & {
  accountId: string; email: string | null; plan: AssistantPlan; tokens: number; lastAt: number; monthUsd: number;
};

export async function getUsage(env: Env, days: number, now = Date.now()) {
  const start = utcDayStart(now) - (days - 1) * DAY_MS;
  const window = " FROM runs WHERE ts BETWEEN ? AND ?";
  const counts = "COALESCE(SUM(cost_micro), 0) / 1e6 AS usd, COUNT(*) AS calls";
  const grouped = (group: string, order: string) => env.DB.prepare(
    `SELECT ${group}, ${counts}${window} GROUP BY 1 ORDER BY ${order}`,
  ).bind(start, now);
  const [settings, totals, daily, byFeature, byProvider, users] = await Promise.all([
    getSettings(env),
    env.DB.prepare(`SELECT ${counts}, COALESCE(SUM(tokens_in),0) AS tokensIn,
      COALESCE(SUM(tokens_out),0) AS tokensOut${window}`).bind(start, now).first<Totals>(),
    grouped("date(ts / 1000, 'unixepoch') AS day", "day").all<Counts & { day: string }>(),
    grouped("COALESCE(feature, 'unknown') AS feature", "usd DESC, feature").all<Counts & { feature: string }>(),
    grouped("COALESCE(provider, model) AS provider", "usd DESC, provider").all<Counts & { provider: string }>(),
    env.DB.prepare(`WITH top_users AS (
      SELECT r.user_id AS accountId, SUM(r.cost_micro) / 1e6 AS usd, COUNT(*) AS calls,
        SUM(r.tokens_in + r.tokens_out) AS tokens, MAX(r.ts) AS lastAt
      FROM runs r JOIN users u ON u.id = r.user_id WHERE r.ts BETWEEN ?2 AND ?1
      GROUP BY r.user_id ORDER BY usd DESC, accountId LIMIT 200
    ) SELECT t.*, i.email, ${accountPlanSql} AS plan,
      (SELECT SUM(cost_micro) / 1e6 FROM runs WHERE user_id = t.accountId AND ts BETWEEN ?3 AND ?1) AS monthUsd
      FROM top_users t JOIN users u ON u.id = t.accountId
      LEFT JOIN email_identities i ON i.user_id = u.id AND i.verified_at IS NOT NULL
      ORDER BY t.usd DESC, t.accountId`).bind(now, start, utcMonthStart(now)).all<User>(),
  ]);
  return {
    totals: totals!, daily: calendarDays(start, days, daily.results, { usd: 0, calls: 0 }),
    byFeature: byFeature.results, byProvider: byProvider.results,
    users: users.results.map(row => {
      const monthUsd = row.monthUsd ?? 0;
      const capUsd = settings.aiCapsUsdPerMonth[row.plan];
      return { ...row, monthUsd, capUsd, pctOfCap: capUsd === 0 ? 100 : monthUsd * 100 / capUsd };
    }),
  };
}
