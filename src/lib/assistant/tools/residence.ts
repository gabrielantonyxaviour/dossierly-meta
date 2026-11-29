import { daysBetween, nextStep } from "../../case/next-step";
import { decisionClockNotice } from "../../legal/summons";
import { checklist } from "../../residence/checklist";
import { daysSinceFiling, daysToFile, filingRecord, fileByDate } from "../../residence/dates";
import { openResidenceLetterDeadlines } from "../../residence/letters";
import { currentStage, nextAppointment, storedStage } from "../../residence/stage";
import { warsawDate, warsawTime } from "../../case/warsaw";
import { TURN } from "../limits";
import { fit } from "./fit";
import type { ToolCtx, ToolOutcome } from "./types";

/** Where the residence case stands: stage, counts and the next dated things. Facts and counts only, no forecast. */
export function residenceStatus(ctx: ToolCtx): ToolOutcome {
  const { snapshot: c, ledger, now } = ctx;
  const today = ledger.today;
  const items = checklist(c);
  const filed = filingRecord(c);
  const stay = c.profile.legalStayUntil ?? null;
  const appt = nextAppointment(c, now);
  const step = nextStep(c, now);
  const open = openResidenceLetterDeadlines(c);
  const add = (iso: string | null | undefined, kind: "profile" | "fact" | "appointment" | "deadline", id?: string) => {
    if (iso) ledger.addDate(iso, { kind, ...(id ? { id } : {}) });
  };
  add(filed?.day, "fact");
  add(stay, "profile");
  add(stay ? fileByDate(stay) : null, "profile");
  for (const d of open) add(d.dueDate, "deadline", d.id);
  if (appt) add(warsawDate(appt.at), "appointment", appt.id);
  if (step?.date) add(step.date, step.kind === "deadline" ? "deadline" : "appointment", step.id ?? undefined);

  const view = {
    stage: currentStage(c, now), storedStage: storedStage(c.profile), permitType: c.profile.permitType ?? null,
    filedOn: filed?.day ?? null, daysSinceFiling: filed ? daysSinceFiling(filed.day, today) : null,
    legalStayUntil: stay, daysToFile: stay ? daysToFile(stay, today) : null,
    checklist: { done: items.filter((i) => i.done).length, total: items.length, notDone: items.filter((i) => !i.done).map((i) => i.id) },
    openLetterDeadlines: open.map((d) => ({ id: d.id, title: d.title, dueDate: d.dueDate, daysLeft: daysBetween(today, d.dueDate) })),
    nextAppointment: appt && { id: appt.id, title: appt.title, date: warsawDate(appt.at), time: warsawTime(appt.at) },
    nextStep: step && { kind: step.kind, id: step.id, title: step.title, date: step.date, daysLeft: step.daysLeft },
    decisionClock: decisionClockNotice(today).text,
    household: (c.profile.household ?? []).length,
  };
  for (const d of open) ledger.touch({ collection: "deadlines", id: d.id, title: d.title.slice(0, 200), date: d.dueDate });
  const text = ledger.tag(fit(view as Record<string, unknown>, TURN.maxToolResultBytes - 2048), { kind: "profile" });
  return { content: ctx.masker.mask(text), stage: "stage.reading_case" };
}
