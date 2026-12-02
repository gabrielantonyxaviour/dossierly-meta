import type { AssistantPlan } from "@/lib/assistant/limits";
import type { Env } from "@/lib/server/env";
import { accountPlanSql, calendarDays, DAY_MS, utcDayStart } from "./reporting";

export async function getOverview(env: Env, now = Date.now()) {
  const today = utcDayStart(now);
  const week = today - 6 * DAY_MS;
  const month = today - 29 * DAY_MS;
  const [users, planCounts, trialCount, purchases, ai, support, signups] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE created_at BETWEEN ?1 AND ?3) AS new7d,
      COUNT(*) FILTER (WHERE created_at BETWEEN ?2 AND ?3) AS new30d FROM users`).bind(week, month, now)
      .first<{ total: number; new7d: number; new30d: number }>(),
    env.DB.prepare(`SELECT ${accountPlanSql} AS plan, COUNT(*) AS n FROM users u GROUP BY 1`)
      .bind(now).all<{ plan: AssistantPlan; n: number }>(),
    env.DB.prepare(`SELECT COUNT(DISTINCT e.user_id) AS n FROM entitlements e JOIN users u ON u.id = e.user_id
      WHERE e.source = 'trial' AND e.revoked_at IS NULL AND e.starts_at <= ?1 AND e.expires_at > ?1`)
      .bind(now).first<{ n: number }>(),
    env.DB.prepare(`SELECT COUNT(*) FILTER (WHERE status = 'succeeded') AS paidCount,
      COALESCE(SUM(amount_grosz) FILTER (WHERE status = 'succeeded'),0) / 100.0 AS paidPln,
      COUNT(*) FILTER (WHERE status = 'refunded') AS refundedCount,
      COALESCE(SUM(amount_grosz) FILTER (WHERE status = 'succeeded' AND paid_at BETWEEN ? AND ?),0) / 100.0 AS last30dPln
      FROM purchases`).bind(month, now).first<{
        paidCount: number; paidPln: number; refundedCount: number; last30dPln: number;
      }>(),
    env.DB.prepare(`SELECT COALESCE(SUM(cost_micro) FILTER (WHERE ts >= ?),0) / 1e6 AS todayUsd,
      COALESCE(SUM(cost_micro) FILTER (WHERE ts >= ?),0) / 1e6 AS d7Usd,
      COALESCE(SUM(cost_micro),0) / 1e6 AS d30Usd FROM runs WHERE ts BETWEEN ? AND ?`).bind(today, week, month, now)
      .first<{ todayUsd: number; d7Usd: number; d30Usd: number }>(),
    env.DB.prepare(`SELECT COUNT(*) FILTER (WHERE status = 'open') AS open,
      COALESCE(SUM(admin_unread),0) AS unreadForAdmins FROM support_threads`)
      .first<{ open: number; unreadForAdmins: number }>(),
    env.DB.prepare(`SELECT date(created_at / 1000,'unixepoch') AS day, COUNT(*) AS count
      FROM users WHERE created_at BETWEEN ? AND ? GROUP BY 1 ORDER BY 1`).bind(month, now)
      .all<{ day: string; count: number }>(),
  ]);
  const plans = { free: 0, trial: 0, one_case: 0, household_year: 0 };
  for (const { plan, n } of planCounts.results) plans[plan] = n;
  return { users, plans, trialsActive: trialCount!.n, purchases, ai, support,
    signupsDaily: calendarDays(month, 30, signups.results, { count: 0 }) };
}
