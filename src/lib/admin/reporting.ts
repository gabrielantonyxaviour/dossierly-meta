/** Set-based equivalent of loadUserState + planOf, for reports over many accounts in one D1 query.
 * 'u' is the users row and ?1 is the reporting instant. A paid grant wins over a trial of the same plan.
 */
export const accountPlanSql = `CASE
  WHEN u.plan_kind = 'judge' AND (u.plan_expires_at IS NULL OR u.plan_expires_at > ?1) THEN 'one_case'
  ELSE COALESCE((
    SELECT CASE WHEN e.source = 'trial' THEN 'trial' ELSE e.plan END FROM entitlements e
    WHERE e.user_id = u.id AND e.revoked_at IS NULL AND e.starts_at <= ?1 AND e.expires_at > ?1
    ORDER BY (e.plan = 'household_year') DESC, (e.source <> 'trial') DESC LIMIT 1
  ), CASE WHEN u.plan_kind = 'case_pass' AND (u.plan_expires_at IS NULL OR u.plan_expires_at > ?1)
          THEN 'one_case' ELSE 'free' END)
END`;

export const DAY_MS = 86_400_000;
export const utcDayStart = (now: number) => Math.floor(now / DAY_MS) * DAY_MS;
export function utcMonthStart(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

export function calendarDays<T extends { day: string }>(start: number, count: number, rows: T[], empty: Omit<T, "day">) {
  const byDay = new Map(rows.map(row => [row.day, row]));
  return Array.from({ length: count }, (_, i) => {
    const day = new Date(start + i * DAY_MS).toISOString().slice(0, 10);
    return byDay.get(day) ?? { day, ...empty };
  });
}
