import { daysBetween, nextStep } from "../../case/next-step";
import { decisionClockNotice } from "../../legal/summons";
import { checklist } from "../../residence/checklist";
import { daysSinceFiling, daysToFile, filingRecord, fileByDate } from "../../residence/dates";
import { openResidenceLetterDeadlines } from "../../residence/letters";
import { currentStage, nextAppointment, storedStage } from "../../residence/stage";
import { warsawDate, warsawTime } from "../../case/warsaw";
import { modelView } from "../model-data";
import { fit } from "./fit";
import type { ReadToolCtx, ToolOutcome } from "./types";

/** Where this residence case stands. Only structured dates from this case receive date tokens. */
export function residenceStatus(ctx: ReadToolCtx): ToolOutcome {
  const { snapshot: c, ledger, now } = ctx;
  const today = ledger.today;
  const items = checklist(c);
  const filed = filingRecord(c);
  const stay = c.profile.legalStayUntil ?? null;
  const appt = nextAppointment(c, now);
  const step = nextStep(c, now);
  const open = openResidenceLetterDeadlines(c);
  const fileBy = stay && fileByDate(stay);
  for (const d of open) {
    ledger.touch({ collection: "deadlines", id: d.id, title: d.title.slice(0, 200), date: d.dueDate });
  }
  const view = {
    stage: currentStage(c, now), storedStage: storedStage(c.profile), permitType: c.profile.permitType ?? null,
    filedOn: filed ? ledger.tagDate(filed.day, { kind: "fact" }) : null,
    daysSinceFiling: filed ? daysSinceFiling(filed.day, today) : null,
    legalStayUntil: stay && ledger.tagDate(stay, { kind: "profile" }),
    fileBy: fileBy && ledger.tagDate(fileBy, { kind: "profile" }),
    daysToFile: stay ? daysToFile(stay, today) : null,
    checklist: {
      done: items.filter(i => i.done).length, total: items.length, notDone: items.filter(i => !i.done).map(i => i.id),
    },
    openLetterDeadlines: open.map(d => ({
      id: d.id, title: d.title, dueDate: ledger.tagDate(d.dueDate, { kind: "deadline", id: d.id }),
      daysLeft: daysBetween(today, d.dueDate),
    })),
    nextAppointment: appt && {
      id: appt.id, title: appt.title, time: warsawTime(appt.at),
      date: ledger.tagDate(warsawDate(appt.at), { kind: "appointment", id: appt.id }),
    },
    nextStep: step && {
      kind: step.kind, id: step.id, title: step.title, daysLeft: step.daysLeft,
      date: step.date && ledger.tagDate(step.date, {
        kind: step.kind === "deadline" ? "deadline" : "appointment", id: step.id ?? undefined,
      }),
    },
    decisionClock: decisionClockNotice(today).text,
    household: (c.profile.household ?? []).length,
  };
  return { content: fit(modelView(view, ctx.masker)), stage: "stage.reading_case" };
}
