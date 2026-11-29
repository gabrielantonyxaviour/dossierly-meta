import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { pointerReducer } from "@/components/app/assistant/guide/pointer-store";
import { restoreRun, WALK_TTL, walkthrough, walkthroughReducer }
  from "@/components/app/assistant/guide/walkthrough-store";
import { getActivePerson, setActivePerson } from "@/lib/client/person";

afterEach(() => { walkthrough.end(); setActivePerson("me"); vi.unstubAllGlobals(); });

it("an old step's cleanup cannot clear a new point at the same target", () => {
  const action = { type: "show", point: { target: "nav.case" } } as const;
  const old = pointerReducer(null, action)!;
  const next = pointerReducer(old, action)!;
  expect(next).not.toBe(old);
  expect(pointerReducer(next, { type: "clear", only: old })).toBe(next);
  expect(pointerReducer(next, { type: "clear", only: next })).toBeNull();
});

it("round-trips a validated step only within the original person's two-hour window", () => {
  const at = 1000;
  const stored = { id: "count_deadline", step: "date", at, person: "me", threadId: null, params: { id: "notice_4" } };
  const raw = JSON.stringify(stored);
  const beforeExpiry = at + WALK_TTL - 1;
  expect(restoreRun(raw, "me", beforeExpiry)).toMatchObject({ step: "date", navigate: false, since: beforeExpiry });
  for (const [person, time] of [["me", at + WALK_TTL], ["helper", at], ["me", at - 1]] as const) {
    expect(restoreRun(raw, person, time)).toBeNull();
  }
  for (const patch of [{ id: "answer_summons" }, { step: "send" }, { params: {} }, { params: { id: "../" } }]) {
    expect(restoreRun(JSON.stringify({ ...stored, ...patch }), "me", at)).toBeNull();
  }
  expect(restoreRun("{", "me", at)).toBeNull();
  const run = restoreRun(raw, "me", at)!;
  expect(walkthroughReducer(run, { type: "start", run: { ...run, step: "route" } })).toBe(run);
  expect(walkthroughReducer(run, { type: "move", at, step: "made_up" })).toBe(run);
  expect(walkthroughReducer(run, { type: "move", at: 2000, step: "open", fresh: true }))
    .toMatchObject({ step: "open", params: {}, since: 2000 });
  expect(walkthroughReducer(run, { type: "end" })).toBeNull();
});

it("persists the run, ignores replacement, and removes it on a person change", () => {
  const storage = new Map();
  vi.stubGlobal("window", {});
  vi.stubGlobal("sessionStorage", { getItem: (k: string) => storage.get(k),
    removeItem: (k: string) => storage.delete(k),
    setItem: (k: string, v: string) => storage.set(k, v) });
  walkthrough.start("count_deadline", "letter_2", "thread_9");
  const run = walkthrough.get()!;
  expect(run.person).toBe(getActivePerson());
  walkthrough.start("count_deadline", "different");
  expect(walkthrough.get()).toBe(run);
  expect(JSON.parse(storage.get("dossierly:mila:walk"))).toMatchObject({ step: "route", params: { id: "letter_2" } });
  setActivePerson("helper");
  expect(walkthrough.get()).toBeNull();
  expect(storage.size).toBe(0);
});

it("runs in memory with storage disabled", () => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("sessionStorage", { setItem() { throw Error("blocked"); }, getItem() { throw Error("blocked"); } });
  walkthrough.start("count_deadline");
  expect(walkthrough.get()?.step).toBe("open");
  walkthrough.end();
  expect(walkthrough.get()).toBeNull();
});
