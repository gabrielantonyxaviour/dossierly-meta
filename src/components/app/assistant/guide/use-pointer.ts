"use client";
import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { mila } from "../store";
import type { PointerView } from "./Pointer";
import { placeCaption } from "./caption-place";
import { assistDom, coverAt, findTarget, reducedMotion, revealTarget } from "./dom";
import { pointer, usePoint, type Point } from "./pointer-store";
import { currentPlace, samePlace } from "./route-match";
import { yieldPlan } from "./yield";
import { walkthrough } from "./walkthrough-store";

let escapedPoint = false;
const hidden: PointerView = { state: "hidden", target: null, tip: { x: 0, y: 0 },
  instant: true, ring: null, caption: null, look: { x: 0, y: 0 } };

function captionFor(el: HTMLElement, tip: PointerView["tip"], text: string, size: DOMRect) {
  const avoid = [];
  const selectors = "[data-assist-ui],[data-assist-sheet],.ui-topbar,.ui-actionbar,.sh-tabbar,label";
  for (const obstacle of document.querySelectorAll(selectors)) {
    if (!obstacle.closest("[data-assist-pointer]") && assistDom.isVisible(obstacle)) {
      avoid.push(obstacle.getBoundingClientRect());
    }
  }
  const labelled = [el, ...el.querySelectorAll("[aria-labelledby]")];
  for (const control of labelled) {
    for (const id of control.getAttribute("aria-labelledby")?.split(/\s+/) ?? []) {
      const label = document.getElementById(id);
      if (label && assistDom.isVisible(label)) avoid.push(label.getBoundingClientRect());
    }
  }
  const preceding = el.previousElementSibling;
  if (preceding?.matches(".label,legend")) avoid.push(preceding.getBoundingClientRect());
  const position = placeCaption({ tip, size, target: el.getBoundingClientRect(), avoid,
    viewport: { width: innerWidth, height: innerHeight } });
  return position && { ...position, text };
}

/** Measure using the presentation component's font, padding, width limit and line clamp. */
function measureCaption(text: string) {
  const probe = document.createElement("p");
  probe.className = "gd-caption";
  probe.style.cssText = "position:fixed;left:0;top:0;visibility:hidden;pointer-events:none";
  probe.setAttribute("aria-hidden", "true");
  probe.textContent = text;
  document.body.appendChild(probe);
  try { return probe.getBoundingClientRect(); } finally { probe.remove(); }
}

export function animatePoint(point: Point, text: string, emit: (view: PointerView) => void) {
  clearTimeout(restoreTimer);
  escapedPoint = false;
  const route = point.place ?? currentPlace(), reduce = reducedMotion();
  const expiresAt = point.expiresAt ?? (point.step ? Infinity : Date.now() + 8000);
  const origin = document.querySelector("[data-assist-origin]")?.getBoundingClientRect();
  const start = origin ? { x: origin.left + origin.width / 2, y: origin.top + origin.height / 2 } :
    { x: innerWidth - 56, y: innerHeight - 56 };
  let frame = 0, missing = -1, arrivedAt = -1, measuredAt = -Infinity, aimAt = -Infinity;
  let revealed: HTMLElement | null = null, tip = start, caption: PointerView["caption"] = null;
  const revision = mila.get().snapRevision;
  let phase: "initial" | "peek" | "scrolled" | "finished" = "initial", settleUntil = 0;
  let captionSize = measureCaption(text), measuredWidth = innerWidth;
  let previous: PointerView | null = null;
  function draw(view: PointerView) {
    if (JSON.stringify(previous) !== JSON.stringify(view)) { previous = view; emit(view); }
  }
  function tick(now: number) {
    if (pointer.get() !== point) return;
    if (!samePlace(route, currentPlace()) || Date.now() >= expiresAt) return pointer.clear(point);
    const el = findTarget(point.target);
    if (!el) {
      if (missing < 0) missing = now;
      if (now - missing >= 1500) return pointer.clear(point);
    } else missing = -1;
    const obscured = { ...hidden, target: point.target };
    if (!el || document.querySelector(".ui-sheet-root,.ui-pop-sheet")) draw(obscured);
    else {
      const cover = coverAt(el);
      const state = mila.get();
      const userOverrode = state.snapRevision !== revision;
      if (cover.sheet && state.open && phase !== "finished" && !userOverrode && now >= settleUntil) {
        let plan = yieldPlan({ width: innerWidth, covered: true, snap: mila.effectiveSnap(state),
          inActionBar: !!el.closest(".ui-actionbar"), canScroll: phase !== "scrolled" });
        if (plan === "scroll") {
          if (!revealTarget(el)) plan = "min";
          phase = "scrolled";
        }
        if (plan === "peek" || plan === "min") {
          mila.yieldTo(plan);
          phase = plan === "peek" ? "peek" : "finished";
        }
        settleUntil = now + 450;
      } else if (revealed !== el && !cover.sheet) {
        revealTarget(el);
        revealed = el;
      }
      if (!cover.visible) draw(obscured);
      else {
        if (arrivedAt < 0) arrivedAt = now;
        const ring = reduce || now - arrivedAt >= 450;
        const r = el.getBoundingClientRect();
        if (ring || now - aimAt >= 100) {
          tip = { x: r.left + Math.min(r.width / 2, 56), y: r.top + Math.min(r.height / 2, 28) };
          aimAt = now;
        }
        if (ring && now - measuredAt >= 100) {
          if (innerWidth !== measuredWidth) { captionSize = measureCaption(text); measuredWidth = innerWidth; }
          caption = captionFor(el, tip, text, captionSize);
          measuredAt = now;
        }
        const first = !reduce && now === arrivedAt;
        draw({ target: point.target, state: ring ? "ring" : "glide", tip: first ? start : tip, instant: first || ring,
          ring: { left: r.left, top: r.top, width: r.width, height: r.height,
            radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0 }, caption: ring ? caption : null,
          look: { x: Math.sign(tip.x - start.x), y: Math.sign(tip.y - start.y) } });
      }
    }
    frame = requestAnimationFrame(tick);
  }

  function key(e: KeyboardEvent) {
    if (e.key === "Escape" && pointer.get() === point) {
      e.preventDefault();
      e.stopImmediatePropagation();
      escapedPoint = true;
      pointer.clear(point);
    }
  }
  function tap(e: PointerEvent) {
    // A walkthrough step's ring stays while the person works the control (live check, 30 Nov: tapping the date
    // cleared it, the sheet came back to full and covered the calendar and step bar).
    if (point.step) return;
    if (e.target instanceof Node && findTarget(point.target)?.contains(e.target)) pointer.clear(point);
  }
  frame = requestAnimationFrame(tick);
  window.addEventListener("keydown", key, true);
  window.addEventListener("pointerdown", tap, true);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("pointerdown", tap, true);
    scheduleRestore(point);
  };
}

let restoreTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleRestore(point: Point) {
  clearTimeout(restoreTimer);
  restoreTimer = setTimeout(() => {
    // During a walkthrough the sheet stays out of the way until the run ends.
    if (walkthrough.get()) return;
    if (!pointer.get() || pointer.get() === point) mila.restore();
  }, 450);
}

export function usePointer(): PointerView {
  const point = usePoint(), t = useT("assistant");
  const [rendered, setRendered] = useState<{ point: Point; view: PointerView } | null>(null);
  useEffect(() => {
    function nextEscape(e: KeyboardEvent) {
      if (e.key !== "Escape" || !escapedPoint || pointer.get()) return;
      escapedPoint = false;
      if (!e.defaultPrevented && mila.get().open && !document.querySelector(".ui-sheet-root,.ui-pop,.ui-pop-sheet")) {
        e.preventDefault();
        mila.close();
      }
    }
    window.addEventListener("keydown", nextEscape);
    return () => { window.removeEventListener("keydown", nextEscape); escapedPoint = false; };
  }, []);
  useEffect(() => {
    if (!point) return;
    return animatePoint(point, t(point.captionKey ?? `target.${point.target}`),
      view => setRendered({ point, view }));
  }, [point, t]);
  return rendered?.point === point && rendered ? rendered.view : hidden;
}
