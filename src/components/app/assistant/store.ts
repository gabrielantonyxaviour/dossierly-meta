"use client";
import { useSyncExternalStore } from "react";
import { getActivePerson } from "@/lib/client/person";
import { pointer } from "./guide/pointer-store";
import { walkthrough } from "./guide/walkthrough-store";

/*
 * Mila's client state, one store for the whole shell: whether the sheet is open and how tall, the open chat, what
 * the current screen shows, the eye and the panel width. Browser storage holds conveniences only.
 */
export type Snap = "peek" | "half" | "full";
export type GuideSnap = Snap | "min";
export type PageEntity = { kind: "document" | "deadline" | "stage" | "task" | "appointment"; id: string };
export type PageContext = { page: string; entity?: PageEntity; label?: string };
type ScreenPage = { path: string; ctx: PageContext };

type State = {
  open: boolean; snap: Snap; yielded: GuideSnap | null; snapRevision: number;
  threadId: string | null; page: ScreenPage | null; eye: boolean; width: number;
  draft: string; nonce: number;
  /** The typed draft is sent on arrival (hold to talk on a call), not only typed in. */
  autoSend: boolean;
};

const OPEN_KEY = "dossierly:mila:open";
const WIDTH_KEY = "dossierly:mila:width";
const EYE_KEY = "dossierly:mila:eye";
const KEEP_MS = 2 * 60 * 60 * 1000;
export const PANEL_MIN = 360;
export const PANEL_MAX = 560;

const read = <T,>(get: () => T, fallback: T): T => { try { return get() ?? fallback; } catch { return fallback; } };
const write = (fn: () => void) => { try { fn(); } catch { /* storage blocked: conveniences only */ } };

let state: State = { open: false, snap: "half", yielded: null, snapRevision: 0,
  threadId: null, page: null, eye: true, width: 400, draft: "", nonce: 0, autoSend: false };
let hydrated = false;
let opener: HTMLElement | null = null;
const listeners = new Set<() => void>();

function hydrate() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  const saved = read(() => JSON.parse(sessionStorage.getItem(OPEN_KEY) ?? "null") as
    { open: boolean; threadId: string | null; at: number; person?: string } | null, null);
  const fresh = saved && Date.now() - saved.at < KEEP_MS;
  // A chat belongs to one person: after a switch (even across a reload) the saved chat is not reopened.
  const samePerson = !saved?.person || saved.person === getActivePerson();
  state = {
    ...state,
    open: fresh ? saved.open : false,
    threadId: fresh && samePerson ? saved.threadId : null,
    eye: read(() => localStorage.getItem(EYE_KEY) !== "off", true),
    width: clampWidth(read(() => Number(localStorage.getItem(WIDTH_KEY)) || 400, 400)),
  };
}

function persist() {
  const saved = { open: state.open, threadId: state.threadId, at: Date.now(), person: getActivePerson() };
  write(() => sessionStorage.setItem(OPEN_KEY, JSON.stringify(saved)));
}

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export function clampWidth(w: number, viewport = typeof window === "undefined" ? 1440 : window.innerWidth) {
  const max = Math.max(PANEL_MIN, Math.min(PANEL_MAX, viewport - 264 - 400));
  return Math.round(Math.min(max, Math.max(PANEL_MIN, w)));
}

export const mila = {
  get: () => { hydrate(); return state; },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
  open(opts: { draft?: string; threadId?: string | null } = {}) {
    if (!state.open && typeof document !== "undefined") opener = document.activeElement as HTMLElement | null;
    set({ open: true, ...(opts.draft !== undefined ? { draft: opts.draft, nonce: state.nonce + 1, autoSend: false } : {}),
      ...(opts.threadId !== undefined ? { threadId: opts.threadId } : {}) });
    persist();
  },
  close() {
    set({ open: false }); persist();
    if (opener?.isConnected) opener.focus(); // focus goes back to what opened Mila
    opener = null;
  },
  clearDraft() { if (state.draft || state.autoSend) set({ draft: "", autoSend: false }); },
  /** Opens Mila and sends a question as if typed (words from hold to talk). */
  ask(text: string) { mila.open(); set({ draft: text, nonce: state.nonce + 1, autoSend: true }); },
  /** Types a question into the composer without sending it. */
  seed(draft: string) { set({ draft, nonce: state.nonce + 1, autoSend: false }); },
  toggle() { if (state.open) mila.close(); else mila.open(); },
  setSnap(snap: Snap) { set({ snap, yielded: null, snapRevision: state.snapRevision + 1 }); },
  effectiveSnap: (s: State): GuideSnap => s.yielded ?? s.snap,
  yieldTo(snap: GuideSnap) { if (state.yielded !== snap) set({ yielded: snap }); },
  restore() { if (state.yielded !== null) set({ yielded: null }); },
  setThread(threadId: string | null) { set({ threadId }); persist(); },
  /** A screen says what it shows; the chip trusts it only while that screen's path is the current one. */
  setPage(path: string, ctx: PageContext | null) {
    const cur = state.page;
    if (!ctx) { if (cur?.path === path) set({ page: null }); return; }
    const same = cur?.path === path && cur.ctx.page === ctx.page && cur.ctx.entity?.id === ctx.entity?.id
      && cur.ctx.label === ctx.label;
    if (!same) set({ page: { path, ctx } });
  },
  setEye(eye: boolean) { set({ eye }); write(() => localStorage.setItem(EYE_KEY, eye ? "on" : "off")); },
  setWidth(width: number) {
    set({ width: clampWidth(width) });
    write(() => localStorage.setItem(WIDTH_KEY, String(state.width)));
  },
  /** A person switch closes the open chat: chats belong to one person. */
  resetForPerson() {
    walkthrough.end();
    pointer.clear();
    set({ threadId: null, yielded: null });
    persist();
  },
};

const server: State = { open: false, snap: "half", yielded: null, snapRevision: 0,
  threadId: null, page: null, eye: true, width: 400, draft: "", nonce: 0, autoSend: false };
export function useMila<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(mila.subscribe, () => pick(mila.get()), () => pick(server));
}
