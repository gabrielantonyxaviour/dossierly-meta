"use client";
import { useEffect, useRef, useState } from "react";
import { AgentAvatar, Markdown, Pill, Skeleton } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { useT } from "@/lib/i18n/client";
import { Blocks } from "./Blocks";
import { parseBlocks } from "@/lib/assistant/schema";
import type { Message } from "./api";
import { MilaComposer } from "./MilaComposer";
import { mila, useMila } from "./store";
import { useThread, type Failure, type Pending } from "./useThread";
import { useCurrentPage } from "./useAssistPage";
import { usePrompts } from "./usePrompts";

const FAILURE_KEY: Record<string, string> = {
  stopped: "errStopped", offline: "errOffline", closed: "errOffline", over_budget: "errBudget",
  rate_limited: "errBusy", models_disabled: "errPaused", daily_limit: "errDaily", not_in_case: "errMissing",
  load: "errLoad",
};

function Bot({ m, onAsk }: { m: Message; onAsk: (q: string) => void }) {
  const t = useT("assistant");
  return (
    <div className="as-bot">
      <AgentAvatar size={28} state="still" />
      <div className="as-bot-body">
        {m.text && <Markdown text={m.text} />}
        <Blocks blocks={parseBlocks(m.blocks)} />
        {m.refs?.length ? (
          <div className="as-refs">{m.refs.map((r, i) => r.url
            ? <a key={i} href={r.url} target="_blank" rel="noreferrer"><Pill icon="external" tone="info">{r.label}</Pill></a>
            : <Pill key={i} icon={r.kind === "law" ? "scale" : "case"}>{r.label}</Pill>)}</div>
        ) : null}
        {m.suggestions?.length ? (
          <div className="as-next">{m.suggestions.map((s) => {
            const text = t(s.key.replace(/^assistant\./, ""));
            return text.startsWith("suggest.") ? null : <button key={s.key} type="button" onClick={() => onAsk(text)}>{text}</button>;
          })}</div>
        ) : null}
      </div>
    </div>
  );
}

function Working({ p }: { p: Pending }) {
  const t = useT("assistant");
  const key = p.stage?.key ?? "stageThinking";
  const said = t(key, p.stage?.params);
  return (
    <>
      <div className="as-user"><p>{p.text}</p></div>
      <div className="as-bot" aria-live="polite" aria-busy="true">
        <AgentAvatar size={28} state="working" />
        <p className="as-working"><span /><span /><span /><em>{said === key ? t("stageThinking") : said}</em></p>
      </div>
    </>
  );
}

function Failed({ f, onRetry }: { f: Failure; onRetry: () => void }) {
  const t = useT("assistant");
  const retryable = f.code !== "daily_limit" && f.code !== "not_in_case";
  return (
    <div className={`as-fail${f.code === "stopped" ? " as-fail--quiet" : ""}`} role={f.code === "stopped" ? undefined : "alert"}>
      <span>{t(FAILURE_KEY[f.code] ?? "errFailed")}</span>
      {retryable && f.text && <button type="button" onClick={onRetry}><Icon name="refresh" size={15} />{t("retry")}</button>}
    </div>
  );
}

/** The chat itself, shared by the sheet and the full page: transcript, working line, prompts and the composer. */
export function ChatSection({ origin, empty }: { origin: "page" | "sheet"; empty: React.ReactNode }) {
  const t = useT("assistant");
  const threadId = useMila((s) => s.threadId);
  const page = useCurrentPage();
  const eye = useMila((s) => s.eye);
  const seed = useMila((s) => s.draft);
  const nonce = useMila((s) => s.nonce);
  const chat = useThread(threadId, origin);
  const prompts = usePrompts(page?.page);
  const [draft, setDraft] = useState(() => (nonce ? seed : ""));
  const [withPage, setWithPage] = useState(true);
  const end = useRef<HTMLDivElement>(null);

  const [seenNonce, setSeenNonce] = useState(nonce);
  if (seenNonce !== nonce) { setSeenNonce(nonce); setDraft(seed); }
  // A failed send puts the words back in the composer, so nothing typed is lost.
  const [seenFailure, setSeenFailure] = useState(chat.failure);
  if (seenFailure !== chat.failure) {
    setSeenFailure(chat.failure);
    if (chat.failure?.text && chat.failure.code !== "stopped" && !draft) setDraft(chat.failure.text);
  }
  const pageKey = `${page.page}|${page.entity?.id ?? ""}`;
  const [seenPage, setSeenPage] = useState(pageKey);
  if (seenPage !== pageKey) { setSeenPage(pageKey); setWithPage(true); }
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [chat.messages, chat.pending, chat.failure]);

  const context = eye && withPage && origin === "sheet" ? page : null;
  const ask = (text: string) => { setDraft(""); void chat.send(text, context); };
  const asked = new Set(chat.messages.filter((m) => m.role === "user").map((m) => m.text));
  const fresh = !chat.loading && !chat.missing && chat.messages.length === 0 && !chat.pending;

  return (
    <div className="as-chat">
      <div className="as-scroll">
        <div className="as-thread">
          {chat.missing && <p className="as-note">{t("missingChat")}</p>}
          {chat.loading && (
            <div className="as-loading" aria-label={t("opening")}>
              <Skeleton h={40} w="62%" r={20} className="as-skel-user" /><Skeleton h={72} /><Skeleton h={40} w="48%" r={20} className="as-skel-user" />
            </div>
          )}
          {fresh && empty}
          {chat.messages.map((m) => m.role === "user"
            ? <div key={m.id} className="as-user"><p>{m.text}</p></div>
            : <Bot key={m.id} m={m} onAsk={ask} />)}
          {chat.pending && <Working p={chat.pending} />}
          {chat.failure && <Failed f={chat.failure} onRetry={() => chat.retry(context)} />}
          <div ref={end} />
        </div>
      </div>
      <MilaComposer
        value={draft} onChange={setDraft} onSubmit={() => ask(draft)} onStop={chat.stop} busy={!!chat.pending}
        chip={origin === "sheet" && eye && withPage ? page : null} onDropChip={() => setWithPage(false)}
        prompts={fresh || !chat.messages.length ? prompts.filter((p) => !asked.has(p)) : []} onPrompt={ask}
        leftToday={chat.leftToday} locked={chat.failure?.code === "daily_limit"}
        focusKey={`${threadId}:${nonce}`} onEscape={origin === "sheet" ? () => mila.close() : undefined}
      />
    </div>
  );
}
