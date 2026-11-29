import { currentStage, nextAppointment } from "../residence/stage";
import type { CaseSnapshot, ResidenceStage } from "./types";
import { warsawDate, warsawToday } from "./warsaw";
export { warsawDate, warsawTime, warsawToday } from "./warsaw";

export type NextStep = {
  kind: "deadline" | "appointment" | "task" | "document" | "stage";
  id: string | null;
  title: string;
  /** YYYY-MM-DD (Europe/Warsaw) when the item is dated. */
  date: string | null;
  /** Negative when overdue. */
  daysLeft: number | null;
  overdue: boolean;
  reason: string;
};

export function nextStepHref(n: NextStep): string {
  if (n.kind === "deadline" && n.id) return `/app/case/deadlines/${n.id}`;
  if (n.kind === "document" && n.id) return `/app/case/documents/${n.id}`;
  if (n.kind === "appointment") return "/app/case?tab=dates";
  if (n.kind === "task") return "/app/case?tab=tasks";
  return "/app/case";
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

const STAGE_HINT: Record<ResidenceStage, string> = {
  start: "Set up your residence case",
  prepare: "Finish preparing your application documents",
  file: "File in MOS and save the receipt",
  waiting: "Check your case status and watch your mail for letters",
  letter: "Check what the letter asks for and when to reply",
  visit: "Prepare for your appointment",
  decision: "Read your decision and note any appeal deadline",
  after: "Check your reporting duties and renewal date",
};
const LEGACY_HINT = {
  just_arrived: "Collect the documents for your residence application",
  filed: "Confirm your application was received (UPO) and note your case number",
};

/** Most urgent open item: dated items by date (overdue first), then undated tasks, missing documents, stage hint. */
export function nextStep(c: CaseSnapshot, now: Date = new Date()): NextStep | null {
  const today = warsawToday(now);
  const dated: NextStep[] = [];
  const mk = (kind: NextStep["kind"], id: string, title: string, date: string, reason: string): NextStep => {
    const daysLeft = daysBetween(today, date);
    return { kind, id, title, date, daysLeft, overdue: daysLeft < 0, reason };
  };
  const openDeadlines = new Map(c.deadlines.filter((d) => d.status === "open").map((d) => [d.id, d]));
  for (const d of openDeadlines.values()) dated.push(mk("deadline", d.id, d.title, d.dueDate, d.computation.rule ?? "Deadline"));
  const a = nextAppointment(c, now);
  if (a) dated.push(mk("appointment", a.id, a.title, warsawDate(a.at), a.purpose || "Appointment"));
  const undated = [];
  for (const t of c.tasks.filter((t) => t.status === "open")) {
    const dl = t.dueDeadlineId ? openDeadlines.get(t.dueDeadlineId) : undefined;
    if (dl) dated.push(mk("task", t.id, t.title, dl.dueDate, `Needed for: ${dl.title}`));
    else undated.push(t);
  }
  // Same date: deadline before task before appointment (the deadline is what hurts).
  const rank = { deadline: 0, task: 1, appointment: 2, document: 3, stage: 4 } as const;
  dated.sort((a, b) => (a.date as string).localeCompare(b.date as string) || rank[a.kind] - rank[b.kind]);
  if (dated[0]) return dated[0];
  const t = undated[0];
  if (t) return { kind: "task", id: t.id, title: t.title, date: null, daysLeft: null, overdue: false, reason: t.detail || "Open task" };
  const doc = c.documents.find((d) => d.status !== "have");
  if (doc) return { kind: "document", id: doc.id, title: `Get: ${doc.title}`, date: null, daysLeft: null, overdue: false, reason: doc.status === "requested" ? "Requested, not yet received" : "Missing document" };
  const stage = currentStage(c, now);
  const old = c.profile.stage;
  let title = STAGE_HINT[stage];
  if (stage === "decision" && c.profile.decision?.outcome === "approved") title = "Arrange to collect your residence card";
  const legacy = !c.profile.residenceStage && !c.profile.decision && !c.facts.filedAt && !c.facts.upoReceivedAt;
  if (legacy && (old === "just_arrived" || old === "filed")) {
    title = LEGACY_HINT[old];
  }
  return { kind: "stage", id: null, title, date: null, daysLeft: null, overdue: false, reason: `Stage: ${stage}` };
}
