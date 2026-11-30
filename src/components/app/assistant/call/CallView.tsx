"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { useLocale, useT } from "@/lib/i18n/client";
import { useDictation } from "@/lib/voice/client/useDictation";
import { mila } from "../store";
import { CallOrb, CallTimer, CallTranscript, CallVisuals } from "./CallParts";
import { useMilaCall } from "./MilaCallProvider";
import { LevelBars } from "./MicButton";

/**
 * A voice call with Mila inside her panel or the full chat (after Ray's call screen): the orb in its live voice ring,
 * the stopwatch, what she put on screen, the transcript in spoken order, mute, type and hang up. The call lives in
 * the provider, so "Back to chat" or another page keeps it going in the floating window. When live voice can't
 * start it becomes hold to talk: the words go to Mila as a normal question, answered in the chat.
 */
export function CallView() {
  const t = useT("assistant");
  const call = useMilaCall()!;
  const locale = useLocale();
  const dictation = useDictation(locale, (said) => { if (said.trim()) { call.showScreen(false); mila.ask(said.trim()); } });
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [holding, setHolding] = useState(false);

  useEffect(() => { call.showScreen(true); return () => call.showScreen(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!call.active && call.state === "idle") call.start(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const ptt = call.state === "failed";
  const live = call.state === "live";
  const back = () => call.showScreen(false);
  const send = async () => {
    const said = (await dictation.stop())?.trim();
    setHolding(false);
    if (said) { call.showScreen(false); mila.ask(said); }
  };
  const press = () => { if (dictation.state === "idle" || dictation.state === "error") { setHolding(true); void dictation.start(); } };
  const release = () => { if (holding && dictation.state === "recording") void send(); };

  const title = ptt ? t("callPttTitle") : live ? t("callLive") : call.state === "ended" ? t("callEnded")
    : call.state === "idle" ? t("callWith") : t("callCalling");
  const said = ptt
    ? dictation.state === "recording" ? (holding ? t("callPttHolding") : t("callPttTap"))
      : dictation.state === "transcribing" ? t("callPttThinking") : dictation.error ?? t("callPtt")
    : call.micWaiting ? t("callMicWaiting")
      : live && call.muted ? t("callMuted") : live ? t("callListening")
        : call.state === "ended" ? t("callEndedSub") : call.state === "idle" ? t("callTap") : t("callConnecting");
  const orbState = live ? (call.partial ? "listening" : "speaking") : call.state === "connecting" ? "working" : "idle";
  const compact = call.visuals.length > 0;

  return (
    <div className="mc-view" data-assist-call="">
      <div className="mc-top">
        <Button variant="ghost" size="sm" icon="back" onClick={back}>{t("callBack")}</Button>
      </div>
      <div className={`mc-hero${compact ? " is-compact" : ""}`}>
        <CallOrb levels={call.levels} size={compact ? 64 : 104} state={ptt ? "idle" : orbState} />
        <h2 className="mc-title">{title}</h2>
        {!ptt && <CallTimer from={call.connectedAt} until={call.endedAt} className="mc-timer" />}
        <p className="mc-status" role="status">{said}</p>
        {call.error && !ptt && <p className="mc-error">{call.error}</p>}
      </div>
      <CallVisuals visuals={call.visuals} />
      <CallTranscript turns={call.turns} partial={call.partial} empty={t("callEmpty")} />
      {typing && live && (
        <form className="mc-type" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { call.type(text.trim()); setText(""); } }}>
          <input className="input" value={text} maxLength={1000} autoFocus aria-label={t("callTypeAria")}
            placeholder={t("callTypePh")} onChange={(e) => setText(e.target.value)} />
          <Button variant="primary" size="sm" type="submit" disabled={!text.trim()}>{t("send")}</Button>
        </form>
      )}
      <div className="mc-controls">
        {ptt ? (
          <>
            <button type="button" className={`mc-ptt${dictation.state === "recording" ? " is-on" : ""}`}
              disabled={dictation.state === "transcribing"}
              onPointerDown={(e) => { if (e.button === 0) press(); }} onPointerUp={release} onPointerCancel={release}
              onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); if (dictation.state === "recording") void send(); else press(); } }}>
              {dictation.state === "recording" ? <LevelBars level={dictation.level} /> : <Icon name="mic" size={20} />}
              <span>{dictation.state === "recording" ? (holding ? t("callPttRelease") : t("send"))
                : dictation.state === "transcribing" ? t("callPttThinking") : t("callPttHold")}</span>
            </button>
            <Button variant="secondary" icon="phone" onClick={call.start}>{t("callRetry")}</Button>
          </>
        ) : call.active ? (
          <>
            <button type="button" className={`mc-round${call.muted ? " is-muted" : ""}`} aria-pressed={call.muted}
              aria-label={call.muted ? t("callUnmute") : t("callMute")} onClick={() => call.mute(!call.muted)}>
              <Icon name="mic" size={20} />
            </button>
            <button type="button" className={`mc-round${typing ? " is-on" : ""}`} aria-pressed={typing}
              aria-label={t("callType")} disabled={!live} onClick={() => setTyping(!typing)}>
              <Icon name="keyboard" size={20} />
            </button>
            <button type="button" className="mc-round mc-hang" aria-label={t("callHangUp")} onClick={call.hangUp}>
              <Icon name="phone" size={20} />
            </button>
          </>
        ) : (
          <>
            <Button variant="agent" icon="phone" onClick={call.start}>{call.state === "ended" ? t("callAgain") : t("callStart")}</Button>
            <Button variant="secondary" onClick={back}>{t("callBack")}</Button>
          </>
        )}
      </div>
    </div>
  );
}
