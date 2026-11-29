import "./assistant-nolive";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StepCard, type StepCardView } from "@/components/app/assistant/guide/StepCard";
import { postProgress } from "@/components/app/assistant/guide/engine";
import { assistEvent } from "@/components/app/assistant/guide/events";
import { pointer } from "@/components/app/assistant/guide/pointer-store";
import { createStepSession } from "@/components/app/assistant/guide/step-session";
import { walkthrough } from "@/components/app/assistant/guide/walkthrough-store";
import { translator } from "@/lib/i18n/translate";
import { CaseStore } from "@/lib/case/store";
import { memorySql } from "@/lib/case/memory-sql";
import { longDate } from "@/lib/client/format";

const letter = "/app/case/documents/letter_7";
const dueDate = "2026-12-14", rule = "KPA art. 57";
function world() {
  const store = new CaseStore(memorySql());
  store.create("documents", { id: "letter_7", kind: "letter", source: "scan", title: "Request for evidence",
    deadlineEvidence: { from: "delivery", period: { amount: 7, unit: "days" }, quote: "7 dni",
      fixedDate: null, delivery: null } });
  const io = { snapshot: () => store.snapshot(), place: vi.fn(() => letter), push: vi.fn(),
    t: translator("en", "assistant"),
    draw: vi.fn<(view: StepCardView) => void>(), notice: vi.fn(), progress: vi.fn(async () => true) };
  const step = () => createStepSession(walkthrough.get()!, io);
  return { io, step, store };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
  // Distinguish this run's events even though vitest shares the client module between tests.
  vi.setSystemTime(Date.now() + (sequence++ * 3600000));
});
let sequence = 0;
afterEach(() => { walkthrough.end(); pointer.clear(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("waits four seconds, names the wrong tab, and only Take me back pushes the expected route again", () => {
  const { io, step } = world();
  walkthrough.start("count_deadline", "letter_7");
  io.place.mockReturnValue("/app");
  const guide = step();
  guide.tick();
  expect(io.push).toHaveBeenCalledExactlyOnceWith(letter);
  io.place.mockReturnValue(letter);
  guide.tick();
  expect(pointer.get()?.target).toBe("letter.delivery.route");
  io.place.mockReturnValue("/app/case?tab=tasks");
  vi.advanceTimersByTime(3999);
  guide.tick();
  expect(pointer.get()).toBeNull();
  expect(io.draw.mock.lastCall?.[0].wrongTurn).toBeNull();
  vi.advanceTimersByTime(1);
  guide.tick();
  expect(io.draw.mock.lastCall?.[0].wrongTurn).toBe("That opened Tasks. This step is on Letter.");
  expect(io.push).toHaveBeenCalledTimes(1);
  guide.actions.onTakeBack();
  expect(io.push).toHaveBeenCalledTimes(2);
  expect(io.push).toHaveBeenLastCalledWith(letter);
  io.place.mockReturnValue(letter);
  guide.tick();
  expect(pointer.get()?.target).toBe("letter.delivery.route");
  guide.dispose();
});

it("captures an opened letter, confirms prefills only by tap, and goes back to the document list", () => {
  const { io, step } = world();
  walkthrough.start("count_deadline");
  io.place.mockReturnValue("/app/case?tab=documents");
  const open = step();
  open.tick();
  io.place.mockReturnValue(letter);
  open.tick();
  expect(walkthrough.get()).toMatchObject({ step: "route", params: { id: "letter_7" } });
  open.dispose();
  const route = step();
  route.tick();
  route.actions.onNext();
  expect(walkthrough.get()?.step).toBe("date");
  const date = step();
  date.tick();
  date.actions.onBack();
  expect(walkthrough.get()).toMatchObject({ step: "route", fresh: true });
  step().actions.onBack();
  expect(walkthrough.get()?.params).toEqual({});
  step().tick();
  expect(io.push).toHaveBeenLastCalledWith("/app/case?tab=documents");
});

it("handles a save between ticks, formats the result, and keeps Done available after a failed POST", async () => {
  const { io, step } = world();
  walkthrough.start("count_deadline", "letter_7", "chat_1");
  const route = step();
  route.tick();
  vi.advanceTimersByTime(10);
  const ref = { collection: "deadlines", id: "date_1" };
  assistEvent("saved", { kind: "confirm_delivery", dueDate, rule, ref });
  route.tick();
  expect(walkthrough.get()).toMatchObject({ step: "result", answer: { dueDate, rule, ref } });
  route.dispose();
  const result = step();
  result.tick();
  const view = io.draw.mock.lastCall![0];
  expect(view.result).toEqual({ due: longDate(dueDate), rule });
  for (const compact of [true, false]) {
    const html = renderToStaticMarkup(createElement(StepCard, { view, act: result.actions, compact }));
    expect(html).toContain(longDate(dueDate));
    expect(html).toContain(rule);
    expect(html).toContain("Done");
  }
  io.progress.mockResolvedValueOnce(false);
  await result.actions.onNext();
  expect(walkthrough.get()?.step).toBe("result");
  expect(io.draw.mock.lastCall?.[0].next).toBe("done");
  await result.actions.onNext();
  expect(io.progress).toHaveBeenLastCalledWith(expect.objectContaining({ threadId: "chat_1",
    answer: { ref, dueDate, rule } }), 7);
  expect(walkthrough.get()).toBeNull();
});

it("checks counted, missing, no-period and non-letter stops before pointing at the form", () => {
  for (const kind of ["counted", "missing", "no_rule", "other"]) {
    const { io, step, store } = world();
    const id = kind === "counted" ? "letter_7" : kind;
    if (kind === "counted") store.create("deadlines", { title: "Reply due", triggeredBy: id, dueDate });
    if (kind === "no_rule" || kind === "other") {
      store.create("documents", { id, kind: kind === "other" ? "other" : "letter", title: "Office enclosure" });
    }
    walkthrough.start("count_deadline", id);
    io.place.mockReturnValue("/app/case/documents/" + id);
    const guide = step();
    guide.tick();
    if (kind === "other") {
      expect(io.draw.mock.lastCall?.[0]).toMatchObject({ canBack: true, next: null });
      guide.actions.onBack();
      expect(walkthrough.get()?.step).toBe("open");
    } else {
      expect(io.notice).toHaveBeenCalledOnce();
      expect(walkthrough.get()).toBeNull();
    }
    expect(pointer.get()?.target ?? null).toBe(kind === "counted" ? "letter.deadline_card" : null);
    guide.dispose();
    walkthrough.end();
    pointer.clear();
  }
});

it("posts only the progress fields to the progress endpoint and propagates a retryable failure", async () => {
  walkthrough.start("count_deadline", "letter_7", "chat_1");
  const ref = { collection: "deadlines", id: "deadline_7" } as const;
  walkthrough.move({ step: "result", answer: { dueDate, rule, ref } });
  const send = vi.mocked(fetch);
  send.mockResolvedValueOnce(new Response(null, { status: 200 }));
  expect(await postProgress(walkthrough.get()!, 7)).toBe(true);
  const [path, init] = send.mock.calls[0];
  expect(path).toBe("/api/assistant/progress");
  expect(init?.method).toBe("POST");
  expect(JSON.parse(String(init?.body))).toEqual({ walkthrough_id: "count_deadline", steps: 7,
    thread_id: "chat_1", saved_ref: ref });
  send.mockResolvedValueOnce(new Response(null, { status: 503 }));
  expect(await postProgress(walkthrough.get()!, 7)).toBe(false);
});
