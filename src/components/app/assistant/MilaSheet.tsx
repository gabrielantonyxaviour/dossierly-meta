"use client";
import { useRef, useState, useSyncExternalStore } from "react";
import { AgentAvatar, IconButton, IconLink } from "@/components/ui";
import { useT } from "@/lib/i18n/client";
import { ChatSection } from "./ChatSection";
import { clampWidth, mila, useMila } from "./store";
import { ThreadList } from "./ThreadList";
import { useCurrentPage } from "./useAssistPage";
import { usePrompts } from "./usePrompts";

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

/** Grip drag on phones: up opens full, down drops a step, far down closes. A tap swaps half and full. */
function useGrip(height: () => number) {
  const snap = useMila((s) => s.snap);
  const start = useRef<{ y: number; t: number } | null>(null);
  const [dy, setDy] = useState(0);
  return {
    dy,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => { start.current = { y: e.clientY, t: Date.now() }; (e.target as Element).setPointerCapture(e.pointerId); },
      onPointerMove: (e: React.PointerEvent) => { if (start.current) setDy(e.clientY - start.current.y); },
      onPointerUp: (e: React.PointerEvent) => {
        const s = start.current; start.current = null; setDy(0);
        if (!s) return;
        const d = e.clientY - s.y;
        if (Math.abs(d) < 6) { mila.setSnap(snap === "half" ? "full" : "half"); return; }
        if (d < -40) { mila.setSnap("full"); return; }
        if (d > height() * 0.15) {
          if (snap === "full" && d < height() * 0.45) mila.setSnap("half"); else mila.close();
        }
      },
      onPointerCancel: () => { start.current = null; setDy(0); },
    },
  };
}

/** Mila beside every screen: a bottom sheet on phones and tablets, a docked, resizable panel on desktop. */
export function MilaSheet() {
  const t = useT("assistant");
  const open = useMila((s) => s.open);
  const snap = useMila((s) => s.snap);
  const eye = useMila((s) => s.eye);
  const width = useMila((s) => s.width);
  const threadId = useMila((s) => s.threadId);
  const isDesk = useDesk();
  const isRoomy = useRoomy();
  const [view, setView] = useState<"chat" | "chats">("chat");
  const box = useRef<HTMLElement>(null);
  const grip = useGrip(() => box.current?.offsetHeight ?? 400);
  if (!open) return null;

  const resize = (e: React.PointerEvent) => {
    const x0 = e.clientX, w0 = width;
    const move = (ev: PointerEvent) => mila.setWidth(w0 + (x0 - ev.clientX));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };

  return (
    <aside
      ref={box} className={`as-sheet as-sheet--${isDesk ? (isRoomy ? "dock" : "float") : snap}`} data-assist-sheet=""
      aria-label={t("sheetAria")} style={isDesk ? { width: clampWidth(width) } : grip.dy ? { transform: `translateY(${Math.max(-80, grip.dy)}px)`, transition: "none" } : undefined}
    >
      {isDesk
        ? <div className="as-resize" role="separator" aria-orientation="vertical" aria-label={t("resize")} onPointerDown={resize} />
        : <div className="as-grip" {...grip.handlers}><span /></div>}
      <header className="as-head">
        <AgentAvatar size={22} state="still" />
        <b>{t("name")}</b>
        <span className="as-head-grow" />
        <IconButton small icon={eye ? "look" : "lock"} label={eye ? t("eyeOn") : t("eyeOff")} onClick={() => mila.setEye(!eye)} />
        <IconButton small icon="chat" label={t("chats")} onClick={() => setView(view === "chats" ? "chat" : "chats")} />
        <IconButton small icon="plus" label={t("newChat")} onClick={() => { mila.setThread(null); setView("chat"); }} />
        <IconLink small icon="external" label={t("openFull")} href={threadId ? `/app/chat?t=${encodeURIComponent(threadId)}` : "/app/chat"} />
        <IconButton small icon="close" label={t("close")} onClick={() => mila.close()} />
      </header>
      {view === "chats"
        ? <ThreadList compact onPick={(id) => { mila.setThread(id); setView("chat"); }} />
        : <ChatSection origin="sheet" empty={<SheetEmpty />} />}
    </aside>
  );
}
