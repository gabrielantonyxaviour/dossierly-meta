import { TARGET_IDS, type TargetId } from "@/lib/assistant/registry/targets";

const targetAttribute = "data-assist-target";
const targets = new Set<string>(TARGET_IDS);
export const isTargetId = (id: unknown): id is TargetId => typeof id === "string" && targets.has(id);
export const assistDom = {
  isVisible(el: Element) {
    const box = el.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return false;
    return el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ??
      getComputedStyle(el).visibility === "visible";
  },
  elementFromPoint: (x: number, y: number) => document.elementFromPoint(x, y),
};

export function findTarget(id: string): HTMLElement | null {
  if (!isTargetId(id) || typeof document === "undefined") return null;
  const matches = document.querySelectorAll<HTMLElement>(`[${targetAttribute}="${id}"]`);
  return Array.from(matches).find(el => !el.closest("[data-assist-ui]") && assistDom.isVisible(el)) ?? null;
}

export function visibleTargets(): TargetId[] {
  const ids = new Set<TargetId>();
  if (typeof document === "undefined") return [];
  for (const el of document.querySelectorAll<HTMLElement>(`[${targetAttribute}]`)) {
    const id = el.dataset.assistTarget;
    if (isTargetId(id) && !el.closest("[data-assist-ui]") && assistDom.isVisible(el)) ids.add(id);
    if (ids.size === 40) break;
  }
  return [...ids];
}

export const readValue = (id: string) => findTarget(id)?.getAttribute("data-assist-value") ?? "";
export const isTouched = (id: string) => findTarget(id)?.hasAttribute("data-assist-touched") ?? false;
export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function coverAt(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const hit = assistDom.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { visible: !!hit && (el.contains(hit) || hit === el), sheet: !!hit?.closest("[data-assist-sheet]") };
}

export function clearBand(target: HTMLElement) {
  const box = target.getBoundingClientRect();
  let top = 0, bottom = window.innerHeight;
  const bars = '.ui-topbar,[data-assist-step-bar="top"],[data-assist-sheet],.ui-actionbar-inner,.sh-tabbar';
  for (const bar of document.querySelectorAll(bars)) {
    if (!assistDom.isVisible(bar) || bar.contains(target)) continue;
    const r = bar.getBoundingClientRect();
    if (r.left >= box.right || r.right <= box.left) continue;
    if (bar.matches('.ui-topbar,[data-assist-step-bar="top"]')) top = Math.max(top, r.bottom);
    else bottom = Math.min(bottom, r.top);
  }
  return { top: top + 16, bottom: bottom - 16 };
}

/** Return whether the scroller has enough travel, including while a smooth scroll is still in flight. */
export function revealTarget(target: HTMLElement): boolean {
  let scroller = target.parentElement;
  while (scroller && !(scroller.scrollHeight > scroller.clientHeight &&
    /(auto|scroll|overlay)/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
  const root = document.scrollingElement;
  const host = scroller ?? root;
  if (!host) return false;
  const band = clearBand(target);
  if (host !== root) {
    const r = host.getBoundingClientRect();
    band.top = Math.max(band.top, r.top + 16);
    band.bottom = Math.min(band.bottom, r.bottom - 16);
  }
  const r = target.getBoundingClientRect();
  const delta = r.top < band.top || r.height > band.bottom - band.top ? r.top - band.top :
    Math.max(0, r.bottom - band.bottom);
  const end = host.scrollTop + delta;
  if (delta) host.scrollTo({ top: end, behavior: reducedMotion() ? "instant" : "smooth" });
  return end >= -1 && end <= host.scrollHeight - host.clientHeight + 1 && r.height <= band.bottom - band.top;
}
