import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import en from "@/messages/en/assistant.json";
import hi from "@/messages/hi/assistant.json";
import ta from "@/messages/ta/assistant.json";
import uk from "@/messages/uk/assistant.json";
import { placeCaption } from "@/components/app/assistant/guide/caption-place";
import { assistDom, clearBand, findTarget, isTouched, readValue, revealTarget, visibleTargets }
  from "@/components/app/assistant/guide/dom";
import { yieldPlan } from "@/components/app/assistant/guide/yield";
import { mila } from "@/components/app/assistant/store";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("uses the first visible registered target outside Mila, in document order and without duplicates", () => {
  const element = (id: string, visible: boolean, inMila = false) => ({
    dataset: { assistTarget: id }, visible, closest: () => inMila ? {} : null,
    getAttribute: () => "online", hasAttribute: () => true,
  });
  const first = element("nav.case", true);
  const all = [element("nav.look", true, true), element("nav.case", false), first, element("nav.case", true),
    element("unregistered", true), element("letter.delivery.inbox", true)];
  vi.spyOn(assistDom, "isVisible").mockImplementation(el => (el as unknown as typeof first).visible);
  vi.stubGlobal("document", { querySelectorAll: (selector: string) => selector === "[data-assist-target]" ? all :
    all.filter(el => selector.includes('"' + el.dataset.assistTarget + '"')) });
  expect(findTarget("nav.case")).toBe(first);
  expect(findTarget('"]')).toBeNull();
  expect(visibleTargets()).toEqual(["nav.case", "letter.delivery.inbox"]);
  expect(readValue("nav.case")).toBe("online");
  expect(isTouched("nav.case")).toBe(true);
});

it("scrolls the nearest capable ancestor into the clear band, allowing 16 px at either end", () => {
  const box = (top: number, bottom: number) => ({ top, bottom, left: 10, right: 200, height: bottom - top });
  const bar = (top: number, bottom: number, upper: boolean) => ({
    matches: () => upper, contains: () => false, getBoundingClientRect: () => box(top, bottom),
  });
  const host = { scrollTop: 0, scrollHeight: 1200, clientHeight: 500, scrollTo: vi.fn(),
    getBoundingClientRect: () => box(20, 600) };
  const target = { parentElement: host, getBoundingClientRect: () => box(520, 560) } as unknown as HTMLElement;
  vi.stubGlobal("window", { innerHeight: 844, matchMedia: () => ({ matches: true }) });
  vi.stubGlobal("document", { scrollingElement: {},
    querySelectorAll: () => [bar(0, 80, true), bar(500, 844, false)] });
  vi.stubGlobal("getComputedStyle", () => ({ overflowY: "auto" }));
  vi.spyOn(assistDom, "isVisible").mockReturnValue(true);
  expect(clearBand(target)).toEqual({ top: 96, bottom: 484 });
  expect(revealTarget(target)).toBe(true);
  expect(host.scrollTo).toHaveBeenCalledWith({ top: 76, behavior: "instant" });
  host.scrollTop = 699;
  expect(revealTarget(target)).toBe(false);
});

it("lowers the phone sheet in stages, tucks the floating panel and leaves the dock alone", () => {
  const plan = { width: 390, snap: "half", covered: true, inActionBar: false } as const;
  expect(yieldPlan({ ...plan, covered: false })).toBe("none");
  expect(yieldPlan(plan)).toBe("peek");
  expect(yieldPlan({ ...plan, width: 1023, snap: "peek" })).toBe("scroll");
  expect(yieldPlan({ ...plan, snap: "peek", canScroll: false })).toBe("min");
  expect(yieldPlan({ ...plan, inActionBar: true })).toBe("min");
  expect(yieldPlan({ ...plan, snap: "min" })).toBe("none");
  for (const width of [1024, 1100, 1279]) expect(yieldPlan({ ...plan, width })).toBe("min");
  expect(yieldPlan({ ...plan, width: 1280 })).toBe("none");
  mila.setSnap("full");
  mila.yieldTo("peek");
  mila.yieldTo("min");
  expect(mila.effectiveSnap(mila.get())).toBe("min");
  mila.restore();
  expect(mila.effectiveSnap(mila.get())).toBe("full");
  mila.yieldTo("peek");
  mila.setSnap("half");
  mila.restore();
  expect(mila.effectiveSnap(mila.get())).toBe("half");
});

it("places the longest localized caption at 390 px, avoiding the label, top bar, sheet and edge", () => {
  const strings = [en, hi, ta, uk].flatMap(messages => Object.entries(messages)
    .filter(([key]) => key.startsWith("target.") || key.startsWith("wt.cd.")).map(([, value]) => value));
  const longest = strings.reduce((a, b) => Array.from(b).length > Array.from(a).length ? b : a);
  expect(longest.length).toBeGreaterThan(72);
  // Fake layout supplies the CSS maximum width and full three lines, including padding.
  const size = { width: Math.min(288, longest.length * 9 + 22), height: 79 };
  const place = { size, tip: { x: 350, y: 460 }, viewport: { width: 390, height: 844 },
    target: { left: 16, top: 432, width: 358, height: 66 },
    avoid: [{ left: 0, top: 0, width: 390, height: 80 }, { left: 0, top: 510, width: 390, height: 334 },
      { left: 14, top: 416, width: 350, height: 10 }] };
  const above = placeCaption(place);
  expect(above?.side).toBe("above");
  expect(above!.left + size.width).toBeLessThanOrEqual(382);
  expect(above!.top + size.height).toBeLessThanOrEqual(416);
  expect(placeCaption({ ...place, avoid: [{ left: 0, top: 0, width: 390, height: 844 }] })).toBeNull();
});

it("tries below the avatar, then beside the target, then below the target", () => {
  const input = { size: { width: 100, height: 40 }, tip: { x: 50, y: 26 }, viewport: { width: 600, height: 500 },
    target: { left: 10, top: 10, width: 100, height: 50 }, avoid: [] };
  expect(placeCaption(input)).toMatchObject({ side: "below", top: 78 });
  const tall = { ...input, target: { ...input.target, height: 120 } };
  expect(placeCaption(tall)).toMatchObject({ side: "right" });
  expect(placeCaption({ ...tall, target: { ...tall.target, width: 580 } })).toMatchObject({ side: "below", top: 142 });
});
