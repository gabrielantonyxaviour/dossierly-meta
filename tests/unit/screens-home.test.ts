import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CaseHeader } from "@/components/app/case/CaseHeader";
import { CasePathCard, ResidenceHero } from "@/components/app/residence/ResidenceHome";
import { nextStep } from "@/lib/case/next-step";
import { memorySql } from "@/lib/case/memory-sql";
import { CaseStore } from "@/lib/case/store";
import type { CaseSnapshot } from "@/lib/case/types";
import { completedStages } from "@/lib/residence/path";

const now = new Date("2027-02-01T23:05:00Z"); // 2 February in Warsaw.
const storeCase = () => new CaseStore(memorySql());
const hero = (c: CaseSnapshot) => renderToStaticMarkup(createElement(ResidenceHero, { c, next: nextStep(c) }));
const fact = (value: string) => ({ value, source: { type: "email", ref: null }, confirmedByUser: true });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.stubGlobal("fetch", () => { throw Error("Unexpected network request"); });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("opens the most urgent item's own screen even when a later open letter determines the stage", () => {
  const s = storeCase();
  s.patchProfile({ residenceStage: "waiting" });
  const doc = s.create("documents", { kind: "letter", title: "Request for insurance" });
  s.create("deadlines", { title: "Supply insurance", dueDate: "2027-02-10", triggeredBy: doc.id });
  const expiry = s.create("deadlines", { title: "Renew passport", dueDate: "2027-02-03" });
  const html = hero(s.snapshot());
  expect(html).toContain(`href="/app/case/deadlines/${expiry.id}"`);
  expect(html).not.toContain('href="/app/residence/letter"');
  s.patch("deadlines", expiry.id, { status: "done" });
  expect(hero(s.snapshot())).toContain('href="/app/residence/letter"');
  s.create("appointments", { title: "Fingerprints", at: "2027-02-04T09:00:00Z" });
  expect(hero(s.snapshot())).toContain('href="/app/residence/visit"');
});

it("distinguishes a legal file-by date from an actual filing, including a UPO-only case", () => {
  const s = storeCase();
  s.patchProfile({ legalStayUntil: "2027-02-20" });
  const header = () => renderToStaticMarkup(createElement(CaseHeader, { c: s.snapshot() }));
  expect(header()).toContain("File by 20 Feb");
  expect(header()).not.toContain("Filed 20 Feb");
  s.patchFacts({ upoReceivedAt: fact("2027-01-31T23:30:00Z") });
  expect(header()).toContain("File by 20 Feb · Filed 1 Feb · from your email");
  s.patchFacts({ filedAt: fact("2027-01-31") });
  expect(header()).toContain("File by 20 Feb · Filed 31 Jan");
});

it("uses the saved appeal deadline and distinguishes its last day from the following Warsaw day", () => {
  const s = storeCase();
  s.patchProfile({ decision: {
    outcome: "refused", deliveredOn: "2027-01-15", validUntil: null, cardCollectedOn: null,
  } });
  s.create("deadlines", { id: "ddl_appeal", title: "Appeal", dueDate: "2027-02-01" });
  const expired = hero(s.snapshot());
  expect(expired).toContain("14 days to appeal ended on");
  expect(expired).not.toContain("0 days left");
  vi.setSystemTime(new Date("2027-02-01T22:59:00Z"));
  expect(hero(s.snapshot())).toContain("0 days left");
});

it("requires a completion record for optional steps on both the path and the case header", () => {
  const s = storeCase();
  s.patchFacts({ upoReceivedAt: fact("2026-12-01") });
  s.patchProfile({ decision: {
    outcome: "approved", deliveredOn: "2027-01-15", validUntil: "2028-01-15", cardCollectedOn: "2027-01-22",
  } });
  s.create("appointments", { title: "Fingerprint visit", at: "2027-01-03T14:00:00Z" });
  let c = s.snapshot();
  expect([...completedStages(c)].sort()).toEqual(["after", "decision", "file", "waiting"]);
  for (const html of [
    renderToStaticMarkup(createElement(CasePathCard, { c })),
    renderToStaticMarkup(createElement(CaseHeader, { c })),
  ]) {
    expect(html.match(/\bis-done\b/g)).toHaveLength(3); // After is the active step.
  }
  const original = s.create("documents", { title: "Letter about insurance", kind: "letter" });
  const deadline = s.create("deadlines", { title: "Reply", triggeredBy: original.id, dueDate: "2027-02-03" });
  expect(completedStages(s.snapshot()).has("letter")).toBe(false);
  s.patch("deadlines", deadline.id, { status: "done" });
  c = s.snapshot();
  expect(completedStages(c).has("letter")).toBe(true);
  expect(completedStages(c).has("visit")).toBe(false);
});
