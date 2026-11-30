import "./assistant-nolive";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { walkthrough } from "@/components/app/assistant/guide/walkthrough-store";
import { mila } from "@/components/app/assistant/store";
import { createActionRunner, readUiActions, startWalkthrough }
  from "@/components/app/assistant/guide/ui-actions";

const route = "/app/case?tab=documents";
const nav = { type: "navigate", page: "case", route };
const point = { type: "point", target: "case.documents.list" };
const msg = { key: "reply-7", fresh: true };

function setup() {
  const runner = createActionRunner();
  const io = { place: vi.fn(() => "/app/chat"), push: vi.fn(), followChat: vi.fn(),
    available: vi.fn(() => false), point: vi.fn(), start: vi.fn() };
  return { io, runner, run: () => runner.run([nav, point], msg, io) };
}
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it("rejects the whole action batch before navigation for forged destinations, targets, order, or duplicates", () => {
  for (const invalid of [[{ ...nav, route: "//outside.example" }], [{ ...nav, page: "home" }],
    [nav, { ...point, target: "unknown" }], [point, nav], [nav, nav], [{ ...point, caption: "unregistered" }],
    [{ type: "walkthrough", id: "answer_summons" }]]) expect(readUiActions(invalid)).toEqual([]);
  expect(readUiActions([nav, point])).toEqual([nav, point]);
});

it("opens the chat before pushing and gives a route and its target separate full eight-second waits", async () => {
  const { io, run } = setup();
  const pending = run();
  expect(io.followChat).toHaveBeenCalledBefore(io.push);
  await vi.advanceTimersByTimeAsync(7999);
  expect(io.available).not.toHaveBeenCalled();
  io.place.mockReturnValue(route);
  await vi.advanceTimersByTimeAsync(8000);
  expect(io.point).not.toHaveBeenCalled();
  io.available.mockReturnValue(true);
  await vi.advanceTimersByTimeAsync(1);
  await pending;
  expect(io.point).toHaveBeenCalledExactlyOnceWith(point.target);
});

it("abandons a timed-out route, a timed-out target, and a destination the person left", async () => {
  for (const stage of ["route", "target", "left"]) {
    const { io, run } = setup();
    if (stage !== "route") io.place.mockReturnValue(route);
    const pending = run();
    await vi.advanceTimersByTimeAsync(800);
    if (stage === "left") {
      io.place.mockReturnValue("/app/help");
      io.available.mockReturnValue(true);
    }
    await vi.advanceTimersByTimeAsync(8000);
    await pending;
    if (stage === "route") expect(io.available).not.toHaveBeenCalled();
    expect(io.point).not.toHaveBeenCalled();
  }
});

it("deduplicates concurrent effects, refuses replay from history and cancels pending work on switch", async () => {
  const { io, runner, run } = setup();
  await runner.run([nav], { key: "old", fresh: false }, io);
  await runner.run([nav], { key: "old", fresh: true }, io);
  expect(io.push).not.toHaveBeenCalled();
  const pending = run();
  await run();
  expect(io.push).toHaveBeenCalledOnce();
  runner.cancel();
  io.place.mockReturnValue(route);
  io.available.mockReturnValue(true);
  await vi.advanceTimersByTimeAsync(100);
  await pending;
  expect(io.point).not.toHaveBeenCalled();
  await run();
  expect(io.point).not.toHaveBeenCalled();
});

it("moves a walkthrough chip from full chat into the sheet once, with the same thread", () => {
  vi.stubGlobal("location", { pathname: "/app/chat" });
  const push = vi.fn(() => {
    expect(mila.get()).toMatchObject({ open: true, threadId: "chat_22" });
  });
  try {
    startWalkthrough("count_deadline", "notice_8", push, "chat_22");
    startWalkthrough("count_deadline", "another", push, "chat_22");
    expect(push).toHaveBeenCalledExactlyOnceWith("/app/case/documents/notice_8");
    expect(walkthrough.get()?.params.id).toBe("notice_8");
  } finally {
    walkthrough.end();
    mila.close();
    vi.unstubAllGlobals();
  }
});
