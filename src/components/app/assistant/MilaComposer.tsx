"use client";
import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { Icon } from "@/components/Icon";
import { useT } from "@/lib/i18n/client";
import { useActivePerson, firstNameOf } from "../people/usePeople";
import { useCaseData } from "../shell/case-data";
import type { PageContext } from "./store";
import { usePageLabel } from "./usePrompts";
import { MicButton } from "./call/MicButton";
import { useMilaCall } from "./call/MilaCallProvider";

const online = {
  subscribe: (l: () => void) => {
    window.addEventListener("online", l); window.addEventListener("offline", l);
    return () => { window.removeEventListener("online", l); window.removeEventListener("offline", l); };
  },
  get: () => navigator.onLine,
};

/** Mila's composer: the page chip, starter prompts, the box. Enter sends, Shift+Enter breaks a line. */
export function MilaComposer(p: {
  value: string; onChange: (v: string) => void; onSubmit: () => void; onStop: () => void; busy: boolean;
  chip: PageContext | null; onDropChip: () => void; prompts: string[]; onPrompt: (q: string) => void;
  leftToday: number | null; locked: boolean; focusKey: string; onEscape?: () => void;
  /** Dictated words, added to the box (never sent by themselves). */
  onDictated: (text: string) => void;
}) {
  const t = useT("assistant");
  const label = usePageLabel();
  const person = useActivePerson();
  const { people } = useCaseData().directory;
  const isOnline = useSyncExternalStore(online.subscribe, online.get, () => true);
  const ta = useRef<HTMLTextAreaElement>(null);
  const call = useMilaCall();
  const viewed = person !== "me" ? people?.find((x) => x.id === person) : undefined;
  const other = viewed?.name ? firstNameOf(viewed.name) : null;

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [p.value]);
  useEffect(() => { ta.current?.focus({ preventScroll: true }); }, [p.focusKey]);

  if (p.locked) {
    return (
      <div className="as-composer">
        <div className="as-locked">
          <b>{t("dailyUsedTitle")}</b>
          <p>{t("dailyUsedBody")}</p>
          <Link href="/app/plan">{t("seePlans")}<Icon name="arrow" size={15} /></Link>
        </div>
      </div>
    );
  }
  return (
    <form className="as-composer" onSubmit={(e) => { e.preventDefault(); if (!p.busy && isOnline) p.onSubmit(); }}>
      {p.prompts.length > 0 && (
        <div className="as-prompts">
          {p.prompts.map((q) => (
            <button key={q} type="button" disabled={p.busy || !isOnline} onClick={() => p.onPrompt(q)}>
              <Icon name="sparkle" size={14} /><span>{q}</span>
            </button>
          ))}
        </div>
      )}
      <div className="as-box">
        {(p.chip || other) && (
          <div className="as-chips">
            {other && <span className="as-chip as-chip--person"><Icon name="case" size={13} />{t("inCase", { name: other })}</span>}
            {p.chip && (
              <span className="as-chip">
                <Icon name="look" size={13} /><span>{t("onPage", { page: label(p.chip) })}</span>
                <button type="button" aria-label={t("dropChip")} onClick={p.onDropChip}><Icon name="close" size={12} /></button>
              </span>
            )}
          </div>
        )}
        <textarea
          ref={ta} rows={1} value={p.value} maxLength={4000} aria-label={t("messageAria")}
          placeholder={isOnline ? t("placeholder") : t("offline")} disabled={!isOnline}
          onChange={(e) => p.onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!p.busy && isOnline && p.value.trim()) p.onSubmit();
            }
            if (e.key === "Escape" && p.onEscape) { e.preventDefault(); p.onEscape(); }
          }}
        />
        <div className="as-box-row">
          {p.leftToday !== null && p.leftToday <= 3 && <span className="as-left">{t("leftToday", { n: p.leftToday })}</span>}
          <span className="as-grow" />
          <MicButton onText={p.onDictated} disabled={!isOnline || p.busy} />
          {call && (
            <button type="button" className="as-tool" disabled={!isOnline} aria-label={call.active ? t("callOpen") : t("callStart")}
              onClick={() => (call.active ? call.showScreen(true) : call.open())}>
              <Icon name="phone" size={18} />
            </button>
          )}
          {p.busy
            ? <button type="button" className="as-send as-send--stop" onClick={p.onStop} aria-label={t("stop")}><Icon name="stop" size={15} /></button>
            : <button type="submit" className="as-send" disabled={!p.value.trim() || !isOnline} aria-label={t("send")}><Icon name="send" size={18} /></button>}
        </div>
      </div>
      <p className="as-fine">{t("fine")}</p>
    </form>
  );
}
