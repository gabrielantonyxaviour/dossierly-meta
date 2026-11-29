"use client";
import { useSyncExternalStore } from "react";
import { z } from "zod";
import { getActivePerson, subscribePerson } from "@/lib/client/person";
import { LIVE_WALKTHROUGH_IDS, walkthroughById } from "@/lib/assistant/registry/walkthroughs";

const key = "dossierly:mila:walk";
export const WALK_TTL = 2 * 60 * 60 * 1000;
const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const savedAnswer = z.object({
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), rule: z.string().max(500).nullish(),
  ref: z.object({ collection: z.literal("deadlines"), id: identifier }),
});
const stored = z.object({
  id: z.enum(LIVE_WALKTHROUGH_IDS), step: z.string(), params: z.object({ id: identifier.optional() }),
  person: identifier, threadId: identifier.nullable(), at: z.number(), answer: savedAnswer.optional(),
}).refine(s => walkthroughById(s.id)?.steps.some(step => step.id === s.step) &&
  (s.step === "open" || !!s.params.id) && (s.step !== "result" || !!s.answer));
type Persisted = z.infer<typeof stored>;
export type Run = Persisted & { since: number; fresh: boolean; navigate: boolean };
type Move = { type: "move"; step: string; at: number; fresh?: boolean; documentId?: string;
  answer?: Run["answer"]; navigate?: boolean };
type Action = { type: "start"; run: Run } | Move | { type: "end" };

export function walkthroughReducer(run: Run | null, action: Action): Run | null {
  if (action.type === "end") return null;
  if (action.type === "start") return run ?? action.run;
  if (!run || !walkthroughById(run.id)?.steps.some(s => s.id === action.step)) return run;
  return { ...run, step: action.step, at: action.at, since: action.fresh ? action.at : run.at,
    fresh: !!action.fresh, navigate: !!action.navigate,
    answer: action.step === "open" ? undefined : action.answer ?? run.answer,
    params: action.step === "open" ? {} : { id: action.documentId ?? run.params.id } };
}

export function restoreRun(raw: string | null, person: string, now: number): Run | null {
  try {
    const data = stored.safeParse(JSON.parse(raw ?? "null"));
    if (!data.success || data.data.person !== person || data.data.at > now ||
      now - data.data.at >= WALK_TTL) {
      return null;
    }
    return { ...data.data, since: now, fresh: false, navigate: false };
  } catch { return null; }
}

let run: Run | null = null, hydrated = false;
const listeners = new Set<() => void>();
function get() {
  if (!hydrated && typeof window !== "undefined") {
    hydrated = true;
    try {
      const raw = sessionStorage.getItem(key);
      run = restoreRun(raw, getActivePerson(), Date.now());
      if (raw && !run) sessionStorage.removeItem(key);
    } catch { /* blocked */ }
    subscribePerson(() => { if (run && run.person !== getActivePerson()) dispatch({ type: "end" }); });
  }
  return run;
}
function dispatch(action: Action) {
  const next = walkthroughReducer(get(), action);
  if (next && !stored.safeParse(next).success) return;
  if (next === run) return;
  run = next;
  try {
    if (run) sessionStorage.setItem(key, JSON.stringify(stored.parse(run)));
    else sessionStorage.removeItem(key);
  } catch { /* storage is optional */ }
  listeners.forEach(fn => fn());
}
export const walkthrough = {
  get,
  start(id: string, documentId?: string, threadId: string | null = null) {
    const at = Date.now();
    const data = stored.safeParse({ id, step: documentId ? "route" : "open", params: { id: documentId },
      threadId, person: getActivePerson(), at });
    if (data.success) dispatch({ type: "start", run: { ...data.data, since: at, fresh: false, navigate: true } });
  },
  move(action: Omit<Move, "type" | "at">) { dispatch({ type: "move", ...action, at: Date.now() }); },
  end: () => dispatch({ type: "end" }),
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
};
export const useWalkthrough = () => useSyncExternalStore(walkthrough.subscribe, get, () => null);
