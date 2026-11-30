"use client";
import { useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { useT } from "@/lib/i18n/client";
import { mila, useMila } from "../store";
import { CallOrb, CallTimer } from "./CallParts";
import { useMilaCall } from "./MilaCallProvider";

const POS_KEY = "dossierly:mila:callpos";
type Pos = { right: number; bottom: number };
const read = (): Pos | null => { try { return JSON.parse(localStorage.getItem(POS_KEY) ?? "null") as Pos | null; } catch { return null; } };
const save = (p: Pos) => { try { localStorage.setItem(POS_KEY, JSON.stringify(p)); } catch { /* conveniences only */ } };
const clamp = (p: Pos): Pos => ({
  right: Math.min(Math.max(8, p.right), Math.max(8, window.innerWidth - 240)),
  bottom: Math.min(Math.max(8, p.bottom), Math.max(8, window.innerHeight - 120)),
});

/**
 * The call while its screen isn't showing (after Ray's call window): a small card above the tab bar with the orb in its
 * ring, "Call with Mila", the stopwatch, mute, open and end. Draggable by the card (a small move tolerance keeps taps
 * working), arrow keys nudge it, the place is remembered. A badge names the last thing Mila showed; it opens the call.
 */
export function CallWindow() {
  const t = useT("assistant");
  const call = useMilaCall();
  const open = useMila((s) => s.open);
  const [pos, setPos] = useState<Pos | null>(() => (typeof window === "undefined" ? null : clamp(read() ?? { right: 16, bottom: 96 })));
  const drag = useRef<{ x: number; y: number; p: Pos; moved: boolean } | null>(null);
  if (!call || !call.active || (call.screen && open) || !pos) return null;

  const reopen = () => { mila.open(); call.showScreen(true); };
  const last = call.visuals[call.visuals.length - 1];
  const move = (p: Pos) => { const c = clamp(p); setPos(c); save(c); };

  return (
    <div className="mc-window" data-assist-call="" role="region" aria-label={t("callWindowAria")}
      style={{ right: pos.right, bottom: `calc(${pos.bottom}px + env(safe-area-inset-bottom, 0px))` }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        drag.current = { x: e.clientX, y: e.clientY, p: pos, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) < 6) return;
        d.moved = true;
        setPos(clamp({ right: d.p.right - dx, bottom: d.p.bottom - dy }));
      }}
      onPointerUp={() => { const d = drag.current; drag.current = null; if (d?.moved) save(pos); else if (d) reopen(); }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        if (e.key === "ArrowLeft") move({ ...pos, right: pos.right + step });
        else if (e.key === "ArrowRight") move({ ...pos, right: pos.right - step });
        else if (e.key === "ArrowUp") move({ ...pos, bottom: pos.bottom + step });
        else if (e.key === "ArrowDown") move({ ...pos, bottom: pos.bottom - step });
        else return;
        e.preventDefault();
      }} tabIndex={0}>
      <div className="mc-window-row">
        <CallOrb levels={call.levels} size={30} state={call.state === "live" ? "speaking" : "working"} />
        <span className="mc-window-text">
          <b>{t("callWith")}</b>
          <CallTimer from={call.connectedAt} until={call.endedAt} className="mc-window-time" />
        </span>
        <button type="button" className={`mc-round mc-round--sm${call.muted ? " is-muted" : ""}`} aria-pressed={call.muted}
          aria-label={call.muted ? t("callUnmute") : t("callMute")} onClick={() => call.mute(!call.muted)}>
          <Icon name="mic" size={16} />
        </button>
        <button type="button" className="mc-round mc-round--sm" aria-label={t("callOpen")} onClick={reopen}>
          <Icon name="chat" size={16} />
        </button>
        <button type="button" className="mc-round mc-round--sm mc-hang" aria-label={t("callHangUp")} onClick={call.hangUp}>
          <Icon name="phone" size={16} />
        </button>
      </div>
      {last && <button type="button" className="mc-badge" onClick={reopen}>{t("callShowed", { label: last.label })}<Icon name="chevron" size={13} /></button>}
    </div>
  );
}
