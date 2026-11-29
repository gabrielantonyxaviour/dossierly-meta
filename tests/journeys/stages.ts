import { expect, vi } from "vitest";
import { PATCH as patchItem } from "@/app/api/case/[kind]/[id]/route";
import { GET as readNext } from "@/app/api/case/next-step/route";
import { POST as write } from "@/app/api/case/residence/route";
import type { CaseSnapshot } from "@/lib/case/types";
import { nextAppointment, openLetterDeadline } from "@/lib/residence/stage";
import type { ResidenceAction } from "@/lib/residence/actions";
import { checklist } from "@/lib/residence/checklist";
import { appealDeadline } from "@/lib/residence/dates";
import { decisionClockNotice } from "@/lib/legal/summons";
import type { JourneySession } from "./session";
import { jointPitLetter } from "./correspondence-tax";
import { readCorrespondence } from "./correspondence";
import { planVisit } from "./visit";
import { checkAfterDuties, checkRefusal, checkStage } from "./stage-screens";

const clock = (day: string) => vi.setSystemTime(new Date(`${day}T12:00:00Z`));
const path = "/api/case/residence";

async function act(s: JourneySession, action: ResidenceAction): Promise<CaseSnapshot> {
  const response = await write(s.req(path, "POST", action));
  expect(response.status, action.action).toBe(200);
  const snapshot = await s.snapshot();
  expect(await response.json()).toEqual(snapshot);
  return snapshot;
}

async function reject(s: JourneySession, action: ResidenceAction, code: string) {
  const before = await s.snapshot();
  const response = await write(s.req(path, "POST", action));
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: expect.any(String), code });
  expect(await s.snapshot()).toEqual(before);
}

async function complete(s: JourneySession, kind: "tasks" | "deadlines", id: string) {
  const req = s.req(`/api/case/${kind}/${id}`, "PATCH", { status: "done" });
  const response = await patchItem(req, { params: Promise.resolve({ kind, id }) });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ id, status: "done" });
}

async function file(s: JourneySession, alreadyFiled?: string) {
  const c = await s.snapshot();
  if (!alreadyFiled) {
    checkStage(c, "prepare");
    for (const item of checklist(c).filter((item) => !item.done)) {
      await act(s, { action: "tick", item: item.id, done: true });
    }
    expect(checklist(await s.snapshot()).every((item) => item.done)).toBe(true);
    checkStage(await act(s, { action: "stage", stage: "file" }), "file");
  }
  clock("2026-12-01");
  const filedOn = alreadyFiled ?? "2026-12-01";
  const caseNumber = c.facts.caseNumber?.value ?? "WSC.II.6151.7216.2026";
  const waiting = await act(s, { action: "filed", filedOn, caseNumber });
  expect(waiting.facts.filedAt).toMatchObject({ value: filedOn, confirmedByUser: true });
  expect(waiting.facts.caseNumber?.value).toBe(caseNumber);
  checkStage(waiting, "waiting");
  expect(decisionClockNotice(filedOn)).toMatchObject({ suspended: true, mayShowOverdue: false });
}

async function replyAndVisit(s: JourneySession, extraLetters: boolean) {
  clock(extraLetters ? "2026-12-23" : "2026-12-03");
  const taxDeadlineId = extraLetters ? await jointPitLetter(s) : null;
  const { documentIds, deadlineIds, appointmentId } = await readCorrespondence(s, extraLetters);
  const c = await s.snapshot();
  checkStage(c, "letter");
  const urgent = openLetterDeadline(c)!;
  expect(deadlineIds).toContain(urgent.id);
  expect(documentIds).toContain(urgent.triggeredBy);
  for (const deadlineId of deadlineIds) {
    for (const task of c.tasks.filter((t) => t.dueDeadlineId === deadlineId)) await complete(s, "tasks", task.id);
    await complete(s, "deadlines", deadlineId);
  }
  const visit = await s.snapshot();
  expect(openLetterDeadline(visit)).toBeNull();
  checkStage(visit, "visit");
  expect(nextAppointment(visit)?.id).toBe(appointmentId);
  if (taxDeadlineId) {
    expect(visit.deadlines.find((d) => d.id === taxDeadlineId)?.status).toBe("open");
    clock("2027-01-04");
    await complete(s, "deadlines", taxDeadlineId);
  }
  clock("2027-01-08");
  await planVisit(s, appointmentId);
  const planned = await s.snapshot();
  for (const id of planned.appointments.find((a) => a.id === appointmentId)!.prepTaskIds) await complete(s, "tasks", id);
  clock("2027-01-13");
  checkStage(await s.snapshot(), "waiting");
}

async function recordDecision(s: JourneySession, refused: boolean) {
  clock("2027-01-18");
  const deliveredOn = "2027-01-18";
  const decision = {
    action: "decision" as const, outcome: refused ? "refused" as const : "approved" as const,
    deliveredOn, validUntil: refused ? null : "2029-02-28",
  };
  await reject(s, { ...decision, deliveredOn: "2026-08-01" }, "date_order");
  const c = await act(s, decision);
  checkStage(c, "decision");
  expect(c.profile.decision).toMatchObject({ outcome: decision.outcome, deliveredOn, validUntil: decision.validUntil });
  if (refused) {
    const appeals = c.deadlines.filter((d) => d.id === "ddl_appeal");
    expect(appeals).toHaveLength(1);
    expect(appeals[0]).toMatchObject({ dueDate: "2027-02-01", status: "open" });
    expect(appeals[0].dueDate).toBe(appealDeadline(deliveredOn).dueDate);
    checkRefusal(c, appeals[0].dueDate);
    expect(appeals[0].computation.steps.join(" ")).toContain("14 days");
    const next = await readNext(s.req("/api/case/next-step"));
    expect(await next.json()).toMatchObject({ nextStep: { id: "ddl_appeal", date: "2027-02-01", daysLeft: 14 } });
    await reject(s, { action: "card", collectedOn: deliveredOn }, "no_approval");
    await complete(s, "deadlines", appeals[0].id);
    expect((await act(s, decision)).deadlines.find((d) => d.id === appeals[0].id)?.status).toBe("done");
    return;
  }
  expect(c.deadlines.some((d) => d.id === "ddl_appeal")).toBe(false);
  await reject(s, { action: "card", collectedOn: "2027-01-17" }, "date_order");
  clock("2027-01-25");
  await reject(s, { action: "filed", filedOn: "2027-01-20", caseNumber: null }, "date_order");
  const after = await act(s, { action: "card", collectedOn: "2027-01-22" });
  checkStage(after, "after");
  expect(after.profile.decision?.cardCollectedOn).toBe("2027-01-22");
  checkAfterDuties(after);
  const corrected = await act(s, { action: "filed", filedOn: after.facts.filedAt!.value, caseNumber: null });
  expect(corrected.profile).toMatchObject({ stage: "decision_received", residenceStage: "after" });
  await reject(s, { ...decision, deliveredOn: "2027-01-25" }, "date_order");
}

export async function runStages(
  s: JourneySession, options: { alreadyFiled?: string; extraLetters?: boolean; refused?: boolean } = {},
) {
  await file(s, options.alreadyFiled);
  await replyAndVisit(s, !!options.extraLetters);
  await recordDecision(s, !!options.refused);
}
