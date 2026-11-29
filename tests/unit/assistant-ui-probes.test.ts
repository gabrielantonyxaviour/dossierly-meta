import "./assistant-nolive";
import { expect, it } from "vitest";
import { applies, nextStep, probeDone, stepClock, type ProbeDom } from "@/components/app/assistant/guide/done";
import { fillRoute, matchRoute, samePlace } from "@/components/app/assistant/guide/route-match";
import { walkthroughById, type Done } from "@/lib/assistant/registry/walkthroughs";

const letter = "/app/case/documents/:id";
const dom: ProbeDom = { value: () => "", touched: () => false, visible: () => false, events: [] };
const probe = (done: Done, patch: Partial<ProbeDom> = {}, place = "/app") =>
  probeDone(done, place, { ...dom, ...patch });

it("captures one bounded id, fills it safely, and compares just path and tab", () => {
  expect(matchRoute(letter, "/app/case/documents/mail-19?assistant=on")).toEqual({ id: "mail-19" });
  for (const id of ["", "../other", "%2F", "a".repeat(65)]) {
    expect(matchRoute(letter, "/app/case/documents/" + id)).toBeNull();
    expect(fillRoute(letter, { id })).toBeNull();
  }
  expect(fillRoute(letter, {})).toBeNull();
  expect(fillRoute(letter, { id: "l_1" })).toBe("/app/case/documents/l_1");
  expect(samePlace("/app/case?tab=dates#today", "/app/case?assistant=on&tab=dates")).toBe(true);
  expect(samePlace("/app/case?tab=dates", "/app/case?tab=tasks")).toBe(false);
});

it("advances a new route, matching event or manual confirmation immediately", () => {
  const event = { name: "saved", detail: { kind: "confirm_delivery" }, at: 100 };
  const done: Done = { kind: "event", name: "saved:confirm_delivery" };
  const route: Done = { kind: "route", pattern: letter };
  const manual: Done = { kind: "manual" };
  for (const [before, after] of [
    [probe(done), probe(done, { events: [event] })],
    [probe(route), probe(route, {}, "/app/case/documents/mail_2")],
    [probe(manual), probe(manual, { manual: true })],
  ]) {
    expect(before.holds).toBe(false);
    expect(stepClock(0, before, false)(after, 100)).toBe(true);
  }
  expect(probe(done, { events: [{ ...event, detail: { kind: "other" } }] }).holds).toBe(false);
});

it("requires continuous uncovered visibility for 350 ms", () => {
  const done: Done = { kind: "visible", target: "deadline.steps" };
  const off = probe(done), on = probe(done, { visible: () => true });
  const ready = stepClock(0, off, false);
  expect(ready(on, 150)).toBe(false);
  expect(ready(off, 400)).toBe(false);
  expect(ready(on, 450)).toBe(false);
  expect(ready(on, 799)).toBe(false);
  expect(ready(on, 800)).toBe(true);
});

it("holds the same touched nonempty value for 500 ms, regardless of how long it was prefilled", () => {
  const done: Done = { kind: "filled", target: "letter.delivery.date" };
  const preset = probe(done, { value: () => "2026-11-30" });
  const touched = (date: string) => probe(done, { touched: () => true, value: () => date });
  const ready = stepClock(0, preset, false);
  expect(ready(preset, 60000)).toBe(false);
  expect(ready(touched(" "), 60100)).toBe(false);
  expect(ready(touched("2026-11-30"), 60200)).toBe(false);
  expect(ready(touched("2026-11-29"), 60600)).toBe(false);
  expect(ready(touched("2026-11-29"), 61099)).toBe(false);
  expect(ready(touched("2026-11-29"), 61100)).toBe(true);
});

it("gives an already-met step 1.3 seconds and requires a fresh change after Back or Skip", () => {
  const done: Done = { kind: "event", name: "delivery.route" };
  const tap = (at: number) => probe(done, { events: [{ name: done.name, detail: undefined, at }] });
  const initial = tap(500);
  const normal = stepClock(1000, initial, false), back = stepClock(1000, initial, true);
  expect(normal(initial, 2299)).toBe(false);
  expect(normal(initial, 2300)).toBe(true);
  expect(back(initial, 60000)).toBe(false);
  expect(back(tap(60001), 60001)).toBe(true);
});

it("skips inapplicable steps going forward and back, including the residence online route", () => {
  const { steps } = walkthroughById("count_deadline")!;
  const visit = (family: string, route: string, from: number, dir: 1 | -1) =>
    steps[nextStep(steps, from, dir, { family, value: () => route })].id;
  expect(visit("tax", "hand", 1, 1)).toBe("date");
  expect(visit("tax", "hand", 4, -1)).toBe("route");
  expect(visit("tax", "online", 1, 1)).toBe("inbox");
  expect(visit("residence", "online", 1, 1)).toBe("done");
  expect(visit("residence", "online", 3, -1)).toBe("route");
  expect(applies([{ letter: "needs_delivery" }], { value: () => "", letter: "counted" })).toBe(false);
});
