"use client";
import { useSyncExternalStore } from "react";
import { currentPlace } from "./route-match";
import type { TargetId } from "@/lib/assistant/registry/targets";

export type Point = { target: TargetId; captionKey?: string; step?: boolean; place?: string; expiresAt?: number };
type Action = { type: "show"; point: Point } | { type: "clear"; only?: Point };
export function pointerReducer(state: Point | null, action: Action): Point | null {
  if (action.type === "show") return { ...action.point };
  return !action.only || state === action.only ? null : state;
}

let point: Point | null = null;
const listeners = new Set<() => void>();
function dispatch(action: Action) {
  const next = pointerReducer(point, action);
  if (point === next) return;
  point = next;
  listeners.forEach(fn => fn());
}
export const pointer = {
  get: () => point,
  show(point: Point) {
    dispatch({ type: "show", point: { ...point, place: typeof location === "undefined" ? undefined : currentPlace(),
      expiresAt: point.step ? undefined : Date.now() + 8000 } });
  },
  clear: (only?: Point) => dispatch({ type: "clear", only }),
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
};
export const usePoint = () => useSyncExternalStore(pointer.subscribe, pointer.get, () => null);
