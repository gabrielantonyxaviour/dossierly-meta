import "./assistant-nolive";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { assistDom } from "@/components/app/assistant/guide/dom";
import type { PointerView } from "@/components/app/assistant/guide/Pointer";
import { pointer } from "@/components/app/assistant/guide/pointer-store";
import { animatePoint } from "@/components/app/assistant/guide/use-pointer";
import { mila } from "@/components/app/assistant/store";

let stop = () => {};
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  stop();
  pointer.clear();
  mila.restore();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(step = false, reduced = false) {
  let x = 10, covered = false, mounted = true, frame: FrameRequestCallback = () => {};
  const window = new EventTarget();
  class TestNode {}
  vi.stubGlobal("Node", TestNode);
  const target = Object.assign(new TestNode(), {
    getBoundingClientRect: () => ({ left: x, top: 150, width: 110, height: 60, bottom: 210, right: x + 110 }),
    querySelectorAll: () => [], getAttribute: () => null,
    contains: (hit: unknown) => hit === target, closest: () => null, parentElement: null, previousElementSibling: null,
  });
  const sheet = { closest: (s: string) => s === "[data-assist-sheet]" ? sheet : null };
  const probe = { style: {}, setAttribute: vi.fn(), remove: vi.fn(),
    getBoundingClientRect: () => ({ width: 140, height: 40 }) };
  vi.stubGlobal("window", Object.assign(window, { matchMedia: () => ({ matches: reduced }) }));
  vi.stubGlobal("innerWidth", 390);
  vi.stubGlobal("innerHeight", 844);
  vi.stubGlobal("location", { pathname: "/app", search: "" });
  vi.stubGlobal("document", { querySelector: () => null,
    querySelectorAll: (s: string) => s.startsWith("[data-assist-target=") && mounted ? [target] : [],
    scrollingElement: null, createElement: () => probe, body: { appendChild: vi.fn() } });
  vi.stubGlobal("getComputedStyle", () => ({ borderTopLeftRadius: "8px" }));
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { frame = fn; return 1; });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.spyOn(assistDom, "isVisible").mockReturnValue(true);
  vi.spyOn(assistDom, "elementFromPoint").mockImplementation(() => (covered ? sheet : target) as unknown as Element);
  const emit = vi.fn<(view: PointerView) => void>();
  pointer.show({ target: "home.next_step", step });
  stop = animatePoint(pointer.get()!, "Your next step", emit);
  let now = 0;
  const tick = (ms: number) => { now += ms; vi.advanceTimersByTime(ms); frame(now); };
  const tap = () => {
    const event = new Event("pointerdown");
    Object.defineProperty(event, "target", { get: () => target });
    window.dispatchEvent(event);
  };
  return { tick, tap, view: () => emit.mock.lastCall?.[0], window, move: (left: number) => { x = left; },
    cover: () => { covered = true; }, remove: () => { mounted = false; } };
}

it("glides from the origin, rings at 450 ms, tracks movement each frame and hides a covered target", () => {
  const p = setup();
  p.tick(0);
  expect(p.view()).toMatchObject({ state: "glide", tip: { x: 334, y: 788 }, instant: true });
  p.tick(16);
  expect(p.view()).toMatchObject({ state: "glide", tip: { x: 65, y: 178 }, instant: false });
  p.tick(433);
  expect(p.view()?.state).toBe("glide");
  p.tick(1);
  expect(p.view()).toMatchObject({ state: "ring", instant: true, ring: { left: 10, radius: 8 },
    caption: { text: "Your next step" } });
  p.move(40);
  p.tick(16);
  expect(p.view()).toMatchObject({ tip: { x: 95, y: 178 }, ring: { left: 40 } });
  p.cover();
  p.tick(16);
  expect(p.view()).toMatchObject({ state: "hidden", ring: null, caption: null });
});

it("skips the glide with reduced motion and a step point clears 1.5 seconds after disappearing", () => {
  const p = setup(true, true);
  p.tick(16);
  expect(p.view()?.state).toBe("ring");
  p.tick(10000);
  expect(pointer.get()).not.toBeNull();
  p.remove();
  p.tick(16);
  p.tick(1499);
  expect(pointer.get()).not.toBeNull();
  p.tick(1);
  expect(pointer.get()).toBeNull();
});

it("expires a free point at eight seconds and clears immediately on a new route", () => {
  const p = setup();
  p.tick(7999);
  expect(pointer.get()).not.toBeNull();
  p.tick(1);
  expect(pointer.get()).toBeNull();
  stop();
  const step = setup(true);
  location.pathname = "/app/case";
  step.tick(16);
  expect(pointer.get()).toBeNull();
});

it("the first Escape consumes the event, the next passes through to the sheet", () => {
  const p = setup(true);
  const escape = () => Object.assign(new Event("keydown", { cancelable: true }), { key: "Escape" });
  expect(p.window.dispatchEvent(escape())).toBe(false);
  expect(pointer.get()).toBeNull();
  expect(p.window.dispatchEvent(escape())).toBe(true);
});

it("clears on a tap inside the target and restores the chosen sheet height after 450 ms", () => {
  const p = setup();
  mila.setSnap("full");
  mila.yieldTo("min");
  p.tap();
  expect(pointer.get()).toBeNull();
  stop();
  vi.advanceTimersByTime(449);
  expect(mila.effectiveSnap(mila.get())).toBe("min");
  vi.advanceTimersByTime(1);
  expect(mila.effectiveSnap(mila.get())).toBe("full");
});

it("leaves the person's new snap in place after a drag during a point", () => {
  mila.open();
  mila.setSnap("half");
  const active = setup();
  active.cover();
  active.tick(0);
  expect(mila.effectiveSnap(mila.get())).toBe("peek");
  mila.setSnap("full");
  active.tick(1000);
  expect(mila.effectiveSnap(mila.get())).toBe("full");
  mila.close();
});
