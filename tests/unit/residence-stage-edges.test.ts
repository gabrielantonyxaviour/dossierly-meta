import { describe, expect, it } from "vitest";
import { CaseStore } from "@/lib/case/store";
import { memorySql } from "@/lib/case/memory-sql";
import { nextStep, warsawToday } from "@/lib/case/next-step";
import { polishHolidays } from "@/lib/legal/holidays";
import { decisionClockNotice } from "@/lib/legal/summons";
import { appealDeadline } from "@/lib/residence/dates";
import { currentStage, nextAppointment } from "@/lib/residence/stage";

const now = new Date("2026-12-23T11:00:00Z");

describe("residence journey calendar boundaries", () => {
  it.each([
    ["2026-10-18", "2026-11-01", "2026-11-02"],
    ["2026-10-28", "2026-11-11", "2026-11-12"],
    ["2026-12-10", "2026-12-24", "2026-12-28"],
    ["2026-12-11", "2026-12-25", "2026-12-28"],
    ["2026-12-12", "2026-12-26", "2026-12-28"],
    ["2026-12-18", "2027-01-01", "2027-01-04"],
    ["2026-12-23", "2027-01-06", "2027-01-07"],
  ])("rolls the 14-day appeal from %s past the %s holiday to %s", (delivered, holiday, dueDate) => {
    expect(polishHolidays(Number(holiday.slice(0, 4))).has(holiday)).toBe(true);
    expect(appealDeadline(delivered).dueDate).toBe(dueDate);
  });

  it("changes the suspended decision-clock notice at midnight in Warsaw on March 5", () => {
    const before = warsawToday(new Date("2027-03-04T22:59:59Z"));
    const after = warsawToday(new Date("2027-03-04T23:00:00Z"));
    expect([before, after]).toEqual(["2027-03-04", "2027-03-05"]);
    expect(decisionClockNotice(before)).toMatchObject({ suspended: true, mayShowOverdue: false });
    expect(decisionClockNotice(after).suspended).toBe(false);
  });

  it("keeps a passport deadline visible without sending the user to a nonexistent letter", () => {
    const store = new CaseStore(memorySql());
    store.patchProfile({ residenceStage: "waiting" });
    const passport = store.create("documents", { kind: "passport", title: "Indian passport" });
    const renew = store.create("deadlines", {
      title: "Renew passport", dueDate: "2026-12-28", triggeredBy: passport.id,
    });
    const c = store.snapshot();
    expect(nextStep(c, now)?.id).toBe(renew.id);
    expect(currentStage(c, now)).toBe("waiting");
  });

  it("selects the earliest appointment when calendar imports and scanned notices use different offsets", () => {
    const store = new CaseStore(memorySql());
    store.create("appointments", { title: "Biometric appointment", at: "2027-01-12T09:45:00Z" });
    const first = store.create("appointments", { title: "Present passport", at: "2027-01-12T10:30:00+01:00" });
    expect(nextAppointment(store.snapshot(), now)?.id).toBe(first.id);
    expect(nextStep(store.snapshot(), now)?.id).toBe(first.id);
  });

  it("gives the same filing, collection and after stage to the next-step API and case path", () => {
    const store = new CaseStore(memorySql());
    store.patchProfile({ residenceStage: "file", stage: "preparing_application" });
    expect(nextStep(store.snapshot(), now)).toMatchObject({ title: "File in MOS and save the receipt" });
    const decision = { outcome: "approved", deliveredOn: "2026-12-01", validUntil: "2028-12-01" };
    store.patchProfile({ stage: "decision_received", decision: { ...decision, cardCollectedOn: null } });
    expect(nextStep(store.snapshot(), now)).toMatchObject({ title: "Arrange to collect your residence card" });
    store.patchProfile({ decision: { ...decision, cardCollectedOn: "2026-12-21" } });
    expect(nextStep(store.snapshot(), now)).toMatchObject({ title: "Check your reporting duties and renewal date" });
  });
});
