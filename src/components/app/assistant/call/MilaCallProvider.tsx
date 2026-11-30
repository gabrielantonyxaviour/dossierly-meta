"use client";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ServerEvent, VoiceTurn } from "@/lib/voice/protocol";
import { useAgentCall } from "@/lib/voice/client/useAgentCall";
import type { Block } from "../api";
import { runLiveActions } from "../guide/ui-actions";
import { mila, useMila } from "../store";
import { useCurrentPage } from "../useAssistPage";
import { silent, type LevelSource } from "./VoiceRing";
import "./call.css";

export type CallVisual = { id: string; block: Block; label: string };
export type CallState = "idle" | "connecting" | "live" | "ended" | "failed";

type Ctx = {
  state: CallState;
  active: boolean;
  error: string | null;
  turns: VoiceTurn[];
  partial: string | null;
  muted: boolean;
  micWaiting: boolean;
  connectedAt: number | null;
  endedAt: number | null;
  visuals: CallVisual[];
  levels: LevelSource;
  /** The call screen is showing (in the sheet or on the full chat), so the floating window stays away. */
  screen: boolean;
  /** Opens the call screen in Mila's panel and calls her, unless a call is already going. */
  open: () => void;
  start: () => void;
  hangUp: () => void;
  mute: (on: boolean) => void;
  type: (text: string) => void;
  showScreen: (on: boolean) => void;
};

const CallContext = createContext<Ctx | null>(null);
export const useMilaCall = () => useContext(CallContext);

const PAGE_DEBOUNCE_MS = 500;

/** "Talk to Dossierly" links: with Mila on, a click calls her beside the page instead of opening /app/call. */
export function useTalkClick() {
  const call = useMilaCall();
  return (e: React.MouseEvent) => {
    if (!call || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    if (call.active) { mila.open(); call.showScreen(true); } else call.open();
  };
}

/**
 * One voice call with Mila, held above the pages (after Ray's call provider), so moving between screens keeps it
 * going in the floating window. The call joins the open chat: the server creates one only once the call is live, and
 * saves a call card into it on hang-up. What Mila shows (a countdown, the law, a letter) and where she points arrive
 * as events; the screen she is looking at follows the person's page.
 */
export function MilaCallProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const page = useCurrentPage();
  const eye = useMila((s) => s.eye);
  const [visuals, setVisuals] = useState<CallVisual[]>([]);
  const [screen, setScreen] = useState(false);
  const [endedAt, setEndedAt] = useState<number | null>(null);
  const seq = useRef(0);
  const pageRef = useRef<typeof page | null>(page);
  useEffect(() => { pageRef.current = eye ? page : null; }, [eye, page]);

  const onExtra = useCallback((ev: ServerEvent) => {
    if (ev.t === "thread") {
      if (!mila.get().threadId) mila.setThread(ev.threadId);
    } else if (ev.t === "visual") {
      const id = `v${++seq.current}`;
      setVisuals((v) => [...v, { id, block: ev.block as Block, label: ev.label }].slice(-12));
    } else if (ev.t === "ui_action") {
      runLiveActions([ev.action], `call:${++seq.current}`, (route) => router.push(route));
    }
  }, [router]);

  const call = useAgentCall({
    mode: "agent",
    extras: () => ({ threadId: mila.get().threadId, page: pageRef.current }),
    onExtra,
    onEnd: () => {
      setEndedAt(Date.now());
      // The server saved the call card into the chat; show it.
      window.dispatchEvent(new Event("dossierly:mila-thread-refresh"));
    },
  });

  const state: CallState = call.status === "error" ? "failed" : call.status;
  const active = state === "connecting" || state === "live";

  // The page in view follows the person while the call runs (debounced; nothing is sent with the eye off).
  const pageKey = eye ? `${page.page}|${page.entity?.id ?? ""}` : "off";
  useEffect(() => {
    if (call.status !== "live" || !eye) return;
    const t = setTimeout(() => call.sendPage(pageRef.current), PAGE_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [pageKey, call.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = useCallback(() => {
    if (call.status === "connecting" || call.status === "live") return;
    setVisuals([]); setEndedAt(null);
    void call.start();
  }, [call]);

  const value = useMemo<Ctx>(() => ({
    state, active, error: call.error, turns: call.turns, partial: call.partial, muted: call.muted,
    micWaiting: call.micWaiting, connectedAt: call.connectedAt, endedAt, visuals, levels: call.levels ?? silent, screen,
    open: () => { mila.open(); setScreen(true); start(); },
    start,
    hangUp: () => call.stop(),
    mute: (on) => call.setMuted(on),
    type: (text) => call.sendText(text),
    showScreen: setScreen,
  }), [state, active, call, endedAt, visuals, screen, start]);

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}
