"use client";
import { Icon } from "@/components/Icon";
import { useLocale, useT } from "@/lib/i18n/client";
import { useDictation } from "@/lib/voice/client/useDictation";

/** Five bars that follow the microphone's level (raw RMS, shown on a speech scale) while recording. */
export function LevelBars({ level }: { level: number }) {
  const shape = [0.55, 0.85, 1, 0.8, 0.5];
  const v = level > 0 ? Math.min(1, Math.max(0, (20 * Math.log10(level) + 58) / 44)) : 0;
  return (
    <span className="mc-bars" aria-hidden="true">
      {shape.map((s, i) => <i key={i} style={{ transform: `scaleY(${Math.max(0.18, Math.min(1, v * s))})` }} />)}
    </span>
  );
}

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * Dictation in Mila's composer (after Ray's): tap to talk, tap again to stop. The words are written into the box,
 * never sent by themselves. While recording: level bars and a clock; Escape or the × throws the recording away.
 */
export function MicButton({ onText, disabled }: { onText: (text: string) => void; disabled?: boolean }) {
  const t = useT("assistant");
  const locale = useLocale();
  const d = useDictation(locale, onText);
  const recording = d.state === "recording";
  const busy = d.state === "transcribing";
  const toggle = async () => {
    if (recording) { const text = (await d.stop())?.trim(); if (text) onText(text); return; }
    if (!busy) await d.start();
  };
  return (
    <span className={`mc-mic${recording ? " is-on" : ""}`}>
      {recording && (
        <>
          <button type="button" className="mc-mic-x" aria-label={t("micCancel")} onClick={d.cancel}><Icon name="close" size={13} /></button>
          <LevelBars level={d.level} />
          <span className="mc-mic-clock ui-num">{clock(d.elapsedMs)}</span>
        </>
      )}
      <button type="button" className="as-tool" disabled={disabled || busy} aria-pressed={recording}
        aria-label={recording ? t("micStop") : busy ? t("micWorking") : t("micStart")}
        onClick={() => void toggle()} onKeyDown={(e) => { if (e.key === "Escape" && recording) { e.preventDefault(); d.cancel(); } }}>
        {busy ? <span className="ui-spin" aria-hidden="true" /> : <Icon name={recording ? "stop" : "mic"} size={18} />}
      </button>
      {d.state === "error" && d.error && <span className="mc-mic-err" role="alert">{d.error}</span>}
    </span>
  );
}
