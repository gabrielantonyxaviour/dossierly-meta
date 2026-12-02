import { z } from "zod";
import type { Env } from "@/lib/server/env";
import { auditStatement } from "./audit";

const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const hours = z.object({
  days: z.array(z.number().int().min(1).max(7)).min(1).max(7).refine(d => new Set(d).size === d.length),
  start: time, end: time, tz: z.literal("Europe/Warsaw"),
}).strict().refine(h => h.start < h.end, "Support hours must end after they start");
const cap = z.number().min(0).max(100);
const caps = z.object({ free: cap, trial: cap, one_case: cap, household_year: cap }).strict();
export const settingsPatch = z.object({
  supportHours: hours.optional(),
  aiCapsUsdPerMonth: caps.partial().optional(),
}).strict().refine(p => !!p.supportHours || Object.keys(p.aiCapsUsdPerMonth ?? {}).length > 0);

const defaults = {
  supportHours: { days: [1, 2, 3, 4, 5], start: "10:00", end: "18:00", tz: "Europe/Warsaw" as const },
  aiCapsUsdPerMonth: { free: 0.5, trial: 1, one_case: 3, household_year: 5 },
};
export type Settings = typeof defaults;

export async function getSettings(env: Env): Promise<Settings> {
  const settings = structuredClone(defaults);
  const { results } = await env.DB.prepare(
    "SELECT key, value FROM admin_settings WHERE key IN ('supportHours','aiCapsUsdPerMonth')",
  ).all<{ key: keyof Settings; value: string }>();
  for (const row of results) {
    const value = { ...defaults[row.key], ...JSON.parse(row.value) };
    if (row.key === "supportHours") settings.supportHours = hours.parse(value);
    else settings.aiCapsUsdPerMonth = caps.parse(value);
  }
  return settings;
}

export async function updateSettings(env: Env, adminEmail: string, patch: unknown) {
  const entries = Object.entries(settingsPatch.parse(patch));
  const now = Date.now();
  const writes = entries.map(([key, value]) => env.DB.prepare(
    `INSERT INTO admin_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = json_patch(admin_settings.value, excluded.value),
       updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  ).bind(key, JSON.stringify(value), now, adminEmail));
  await env.DB.batch([...writes, auditStatement(env, adminEmail, "settings.update", entries.map(([k]) => k).join(","),
    JSON.stringify(Object.fromEntries(entries)), now)]);
  return getSettings(env);
}

export function isWithinSupportHours(settings: Settings, now: Date | number = Date.now()): boolean {
  const { days, start, end, tz } = settings.supportHours;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value ?? "";
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(value("weekday")) + 1;
  const clock = `${value("hour")}:${value("minute")}`;
  return days.includes(day) && clock >= start && clock < end;
}
