"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, EmptyState, ErrorState, InlineError, Skeleton, TopBar } from "@/components/ui";
import { call, friendlyError } from "@/lib/client/api";
import { track } from "@/lib/client/analytics";
import { useT } from "@/lib/i18n/client";
import "@/components/ui/shell.css";
import "./person.css";

/* "Talk to a person": one conversation with Dossierly's team, answered from the admin console. */

type Message = { id: string; author: "user" | "admin"; body: string; createdAt: number };
type Hours = { days: number[]; start: string; end: string; tz: string };
type State = { thread: { id: string; status: "open" | "answered" | "closed"; messages: Message[] } | null; hours: Hours; open: boolean };

const time = (ms: number) => new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function PersonChat() {
  const t = useT("support");
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sendError, setSendError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const r = await call<State>("/api/support");
    if (r.ok) { setState(r.data); setError(null); } else setError(friendlyError(r));
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 20_000);
    return () => clearInterval(timer);
  }, [load]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [state?.thread?.messages.length]);

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true); setSendError(null);
    const r = await call<State>("/api/support", { method: "POST", body: JSON.stringify({ body }) });
    setBusy(false);
    if (!r.ok) { setSendError(r.code === "rate_limited" ? t("tooMany") : friendlyError(r)); return; }
    if (!state?.thread || state.thread.status === "closed") track("support_started");
    setText("");
    if (r.data && "thread" in r.data) setState(r.data); else void load();
  };

  const days = state ? state.hours.days.map((d) => t(`day${d}`)).join(", ") : "";
  const hoursLine = state ? t("hours", { days, start: state.hours.start, end: state.hours.end }) : "";
  const messages = state?.thread && state.thread.status !== "closed" ? state.thread.messages : [];

  return (
    <div className="sh-page pc">
      <TopBar title={t("title")} back={{ href: "/app/help", label: t("back") }} sub={t("lead")} />
      {error && !state && <ErrorState message={error} onRetry={() => void load()} />}
      {!state && !error && <><Skeleton h={64} r={16} /><Skeleton h={180} r={20} /></>}
      {state && (
        <>
          <p className={`pc-hours${state.open ? " is-open" : ""}`} role="status">
            <span className="pc-dot" aria-hidden="true" />{state.open ? t("openNow") : t("closedNow")} · {hoursLine}
          </p>
          <Card className="pc-thread">
            {messages.length === 0
              ? <EmptyState icon="chat" title={t("emptyTitle")}>{t("emptyBody")}</EmptyState>
              : (
                <ol className="pc-list">
                  {messages.map((m) => (
                    <li key={m.id} className={`pc-msg pc-${m.author}`}>
                      <div className="pc-bubble">{m.body}</div>
                      <span className="ui-meta">{m.author === "admin" ? t("fromTeam") : t("fromYou")} · {time(m.createdAt)}</span>
                    </li>
                  ))}
                </ol>
              )}
            <div ref={end} />
          </Card>
          <div className="pc-compose">
            <label className="ui-field">
              <span className="ui-meta">{t("label")}</span>
              <textarea id="support-message" className="ui-input" rows={4} maxLength={2000} value={text} placeholder={t("placeholder")}
                onChange={(e) => setText(e.target.value)} />
            </label>
            {sendError && <InlineError message={sendError} />}
            <p className="ui-meta">{t("privacy")}</p>
            <Button variant="primary" disabled={!text.trim() || busy} loading={busy} onClick={() => void send()}>{t("send")}</Button>
          </div>
        </>
      )}
    </div>
  );
}
