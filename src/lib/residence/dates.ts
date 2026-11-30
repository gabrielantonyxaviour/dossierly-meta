import { computeKpaDeadline, type ComputedDeadline } from "@/lib/legal/deadlines";
import { addDays, addMonths } from "@/lib/legal/calendar";
import type { CaseSnapshot } from "@/lib/case/types";
import { warsawDate } from "@/lib/case/warsaw";
import { daysBetween } from "@/lib/case/next-step";

/*
 * Residence-case dates. Pure, on YYYY-MM-DD Europe/Warsaw calendar days.
 *  - file by: the last day of legal stay (Ustawa o cudzoziemcach art. 105 ust. 1); MOS is online, so no weekend roll-over;
 *    Business filing deadline confirmed 2026-11-30: https://migrant.poznan.uw.gov.pl/en/procedury/business-activity
 *  - start by: 8 weeks earlier (Dossierly's recommendation: the employer annex alone can take weeks);
 *  - appeal: 14 days from delivery of a refusal (KPA art. 129 §2), counted by the KPA engine;
 *  - renewal prep: 3 months before the permit ends (a new application, filed before the old stay ends).
 */

export const START_WEEKS_BEFORE = 8;

export const fileByDate = (legalStayUntil: string): string => legalStayUntil;

export const startByDate = (legalStayUntil: string): string => addDays(fileByDate(legalStayUntil), -START_WEEKS_BEFORE * 7);

export const renewalPrepDate = (permitEnds: string): string => addMonths(permitEnds, -3).date;

/** Imported case facts can contain timestamps or unstructured text. Prefer a usable filing date. */
export function filingRecord(c: CaseSnapshot) {
  for (const fact of [c.facts.filedAt, c.facts.upoReceivedAt]) {
    if (!fact) continue;
    const value = fact.value;
    if (/^\d{4}-\d{2}-\d{2}T/.test(value) && /(?:Z|[+-]\d\d:\d\d)$/.test(value)
      && Number.isFinite(Date.parse(value))) return { day: warsawDate(value), source: fact.source };
    const day = value;
    const time = Date.parse(`${day}T00:00:00Z`);
    if (Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day) {
      return { day, source: fact.source };
    }
  }
  return null;
}

export const APPEAL_DEADLINE_ID = "ddl_appeal";

export function appealPeriod(c: CaseSnapshot, deliveredOn: string, today: string) {
  const saved = c.deadlines.find(d => d.id === APPEAL_DEADLINE_ID);
  const period = saved ? { dueDate: saved.dueDate, steps: saved.computation.steps } : appealDeadline(deliveredOn);
  return { ...period, daysLeft: daysBetween(today, period.dueDate) };
}

/** Days left to file (negative once the last day has passed). */
export const daysToFile = (legalStayUntil: string, today: string): number => daysBetween(today, fileByDate(legalStayUntil));

/** Day N of the wait, counting the filing day as day 0. */
export const daysSinceFiling = (filedOn: string, today: string): number => Math.max(0, daysBetween(filedOn, today));

/** Appeal deadline for a refusal delivered on `deliveredOn` (14 days, KPA art. 129 §2, roll-over per art. 57 §4). */
export function appealDeadline(deliveredOn: string): ComputedDeadline {
  return computeKpaDeadline({ start: { kind: "delivery", date: deliveredOn }, period: { amount: 14, unit: "days" }, legalBasis: "KPA art. 129 §2" });
}

/** Share of the regional average wait already behind the person, 0..1 (can exceed the average: capped at 1). */
export const waitShare = (daysWaited: number, avgDays: number): number => Math.max(0, Math.min(1, avgDays > 0 ? daysWaited / avgDays : 0));

/** "Thursday 14 January 2027": weekday spelled out, for tests, prompts and logs (the UI formats per locale). */
export function weekdayLabel(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(d).replace(",", "");
}
