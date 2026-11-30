"use client";
import { useEffect, useRef, useState } from "react";
import { AgentAvatar } from "@/components/ui";
import { useT } from "@/lib/i18n/client";
import type { VoiceTurn } from "@/lib/voice/protocol";
import { Blocks } from "../Blocks";
import type { CallVisual } from "./MilaCallProvider";
import { VoiceRing, type LevelSource } from "./VoiceRing";

/** "mm:ss" (or "h:mm:ss") from a start time, ticking once a second until `until`. */
export function CallTimer({ from, until, className }: { from: number | null; until: number | null; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (from === null || until !== null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [from, until]);
  if (from === null) return null;
  const s = Math.max(0, Math.floor(((until ?? now) - from) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return <span className={`ui-num${className ? ` ${className}` : ""}`}>{h ? `${h}:${pad(m)}` : m}:{pad(r)}</span>;
}

/** Mila's orb inside her live voice ring. */
export function CallOrb({ levels, size, state }: {
  levels: LevelSource; size: number; state: "idle" | "listening" | "speaking" | "working";
}) {
  const orb = useRef<HTMLSpanElement>(null);
  return (
    <div className="mc-orb" style={{ width: size * 1.75, height: size * 1.75 }}>
      <VoiceRing source={levels} orb={orb} />
      <span ref={orb} className="mc-orb-in"><AgentAvatar size={size} state={state} /></span>
    </div>
  );
}

/** What Mila put on screen during the call: the newest in front, up to two earlier ones peeking behind it. */
export function CallVisuals({ visuals }: { visuals: CallVisual[] }) {
  const t = useT("assistant");
  const [at, setAt] = useState(visuals.length - 1);
  const [seen, setSeen] = useState(visuals.length);
  if (seen !== visuals.length) { setSeen(visuals.length); setAt(visuals.length - 1); }
  const start = useRef<number | null>(null);
  if (!visuals.length) return null;
  const i = Math.min(Math.max(0, at), visuals.length - 1);
  const cur = visuals[i]!;
  const go = (d: number) => setAt((x) => Math.min(visuals.length - 1, Math.max(0, x + d)));
  const behind = Math.min(2, i);
  return (
    <section className="mc-visuals" aria-roledescription="carousel" aria-label={t("callShownAria")}
      onKeyDown={(e) => { if (e.key === "ArrowLeft") go(-1); if (e.key === "ArrowRight") go(1); }}
      onPointerDown={(e) => { start.current = e.clientX; }}
      onPointerUp={(e) => { if (start.current !== null && Math.abs(e.clientX - start.current) > 40) go(e.clientX < start.current ? 1 : -1); start.current = null; }}>
      <header className="mc-visuals-head">
        <span>{t("callShowed", { label: cur.label })}</span>
        {visuals.length > 1 && (
          <span className="mc-visuals-nav">
            <button type="button" aria-label={t("callPrev")} disabled={i === 0} onClick={() => go(-1)}>‹</button>
            <span className="ui-num">{i + 1}/{visuals.length}</span>
            <button type="button" aria-label={t("callNext")} disabled={i === visuals.length - 1} onClick={() => go(1)}>›</button>
          </span>
        )}
      </header>
      <div className={`mc-stack mc-stack--${behind}`}>
        <div key={cur.id} className="mc-card" aria-live="polite"><Blocks blocks={[cur.block]} /></div>
      </div>
    </section>
  );
}

/** The call in the order things were said; the line still being heard shows faint. */
export function CallTranscript({ turns, partial, empty }: { turns: VoiceTurn[]; partial: string | null; empty: string }) {
  const t = useT("assistant");
  const end = useRef<HTMLLIElement>(null);
  const lines = turns.filter((x) => x.text.trim());
  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [lines.length, partial]);
  if (!lines.length && !partial) return <p className="mc-empty">{empty}</p>;
  return (
    <ol className="mc-lines" aria-label={t("callTranscriptAria")}>
      {lines.map((x) => (
        <li key={x.id} className={x.who === "agent" ? "is-mila" : "is-you"}>
          <b>{x.who === "agent" ? t("name") : t("callYou")}</b><span>{x.text}</span>
        </li>
      ))}
      {partial && <li className="is-you is-partial"><b>{t("callYou")}</b><span>{partial}</span></li>}
      <li ref={end} aria-hidden="true" className="mc-end" />
    </ol>
  );
}
