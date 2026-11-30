"use client";
import { useRef, useState, useSyncExternalStore } from "react";
import { AgentAvatar, IconButton, IconLink } from "@/components/ui";
import { useT } from "@/lib/i18n/client";
import { ChatSection } from "./ChatSection";
import { clampWidth, mila, PANEL_MAX, PANEL_MIN, useMila, type Snap } from "./store";
import { ThreadList } from "./ThreadList";
import { useCurrentPage } from "./useAssistPage";
import { usePrompts } from "./usePrompts";
import { CallView } from "./call/CallView";
import { useMilaCall } from "./call/MilaCallProvider";

const media = (q: string) => ({
  subscribe: (l: () => void) => { const m = window.matchMedia(q); m.addEventListener("change", l); return () => m.removeEventListener("change", l); },
  get: () => window.matchMedia(q).matches,
});
const desk = media("(min-width: 1024px)");
const roomy = media("(min-width: 1280px)");
/** Desktop layout (sidebar, no tab bar). */
export const useDesk = () => useSyncExternalStore(desk.subscribe, desk.get, () => false);
/** Wide enough to dock Mila beside the page; between 1024 and 1279 she floats over it instead. */
export const useRoomy = () => useSyncExternalStore(roomy.subscribe, roomy.get, () => false);

function SheetEmpty() {
  const t = useT("assistant");
  const page = useCurrentPage();
  const prompts = usePrompts(page?.page);
  return (
    <div className="as-empty as-empty--sheet">
      <AgentAvatar size={52} state="idle" />
      <p className="as-empty-title">{t("sheetHello")}</p>
      <p className="as-empty-sub">{prompts.length ? t("sheetSub") : ""}</p>
    </div>
  );
}

const DOWN: Record<Snap, Snap | null> = { full: "half", half: "peek", peek: null };
const UP: Record<Snap, Snap> = { peek: "half", half: "full", full: "full" };

/** Grip drag on phones: up grows a step, down shrinks a step, far down from the smallest closes. A tap or Enter grows. */
function useGrip(height: () => number) {
  const snap = useMila((s) => s.snap);
  const start = useRef<number | null>(null);
  const [dy, setDy] = useState(0);
  const end = () => { start.current = null; setDy(0); };
  return {
    dy,
    props: {
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => { start.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); },
      onPointerMove: (e: React.PointerEvent) => { if (start.current !== null) setDy(e.clientY - start.current); },
      onPointerUp: (e: React.PointerEvent) => {
        const y0 = start.current; end();
        if (y0 === null) return;
        const d = e.clientY - y0;
        if (Math.abs(d) < 6) { mila.setSnap(snap === "full" ? "half" : UP[snap]); return; }
        if (d < -40) { mila.setSnap(UP[snap]); return; }
        if (d > height() * 0.15) { const next = DOWN[snap]; if (next) mila.setSnap(next); else mila.close(); }
      },
      onPointerCancel: end,
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === "ArrowUp") { e.preventDefault(); mila.setSnap(UP[snap]); }
        if (e.key === "ArrowDown") { e.preventDefault(); const next = DOWN[snap]; if (next) mila.setSnap(next); }
      },
      onClick: (e: React.MouseEvent) => { if (e.detail === 0) mila.setSnap(snap === "full" ? "half" : UP[snap]); },
    },
  };
}

/** Mila beside every screen: a bottom sheet on phones and tablets, a docked, resizable panel on desktop. */
export function MilaSheet() {
  const t = useT("assistant");
  const open = useMila((s) => s.open);
  const snap = useMila(mila.effectiveSnap);
  const eye = useMila((s) => s.eye);
  const width = useMila((s) => s.width);
  const threadId = useMila((s) => s.threadId);
  const isDesk = useDesk();
  const isRoomy = useRoomy();
  const [view, setView] = useState<"chat" | "chats">("chat");
  const box = useRef<HTMLElement>(null);
  const grip = useGrip(() => box.current?.offsetHeight ?? 400);
  const call = useMilaCall();
  if (!open) return null;
  const onCall = !!call?.screen;

  const resize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const el = e.currentTarget, x0 = e.clientX, w0 = width;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => mila.setWidth(w0 + (x0 - ev.clientX));
    const stop = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", stop); el.removeEventListener("pointercancel", stop); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", stop); el.addEventListener("pointercancel", stop);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".ui-sheet-root, .ui-pop")) return;
    e.preventDefault();
    mila.close();
  };

  return (
    <aside
      ref={box} className={`as-sheet as-sheet--${isDesk ? (isRoomy ? "dock" : snap === "min" ? "float as-sheet--tucked" : "float") : snap}`} data-assist-sheet=""
      data-snap={isDesk ? undefined : snap} aria-label={t("sheetAria")} onKeyDown={onKeyDown}
      style={isDesk ? { width: clampWidth(width) }
        : grip.dy ? { transform: `translateY(${Math.max(-80, grip.dy)}px)`, transition: "none" } : undefined}
    >
      {isDesk
        ? <div className="as-resize" role="separator" aria-orientation="vertical" aria-label={t("resize")} tabIndex={0}
            aria-valuemin={PANEL_MIN} aria-valuemax={PANEL_MAX} aria-valuenow={clampWidth(width)} onPointerDown={resize}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") { e.preventDefault(); mila.setWidth(width + 16); }
              if (e.key === "ArrowRight") { e.preventDefault(); mila.setWidth(width - 16); }
            }} />
        : <button type="button" className="as-grip" aria-label={t("resizeSheet")} {...grip.props}><span /></button>}
      <header className="as-head">
        <AgentAvatar size={22} state="still" />
        <b>{t("name")}</b>
        <span className="as-head-grow" />
        {call && (
          <IconButton small icon="phone" label={call.active ? t("callOpen") : t("callStart")}
            className={call.active ? "as-head-live" : undefined}
            onClick={() => { setView("chat"); if (call.active) call.showScreen(true); else call.open(); }} />
        )}
        <IconButton small icon={eye ? "look" : "lock"} label={eye ? t("eyeOn") : t("eyeOff")} onClick={() => mila.setEye(!eye)} />
        <IconButton small icon="chat" label={t("chats")} onClick={() => setView(view === "chats" ? "chat" : "chats")} />
        <IconButton small icon="plus" label={t("newChat")} onClick={() => { mila.setThread(null); setView("chat"); }} />
        <IconLink small icon="external" label={t("openFull")} href={threadId ? `/app/chat?t=${encodeURIComponent(threadId)}` : "/app/chat"} />
        <IconButton small icon="close" label={t("close")} onClick={() => mila.close()} />
      </header>
      {onCall ? <CallView /> : view === "chats"
        ? <ThreadList compact onPick={(id) => { mila.setThread(id); setView("chat"); }} />
        : <ChatSection origin="sheet" empty={<SheetEmpty />} />}
    </aside>
  );
}
