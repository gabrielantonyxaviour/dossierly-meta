"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AgentAvatar, Markdown, Pill, Skeleton } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { useT } from "@/lib/i18n/client";
import { Blocks } from "./Blocks";
import { parseBlocks, withoutGuide } from "@/lib/assistant/schema";
import type { Message } from "./api";
import { MilaComposer } from "./MilaComposer";
import { hrefForOrigin } from "./pages";
import { mila, useMila } from "./store";
import { useThread, type Failure, type Pending } from "./useThread";
import { useCurrentPage } from "./useAssistPage";
import { usePageLabel, usePrompts } from "./usePrompts";
import { useRouter } from "next/navigation";
import { useGuideEnabled } from "./MilaProvider";
import { GuideSlot } from "./guide/AssistLayer";
import { startWalkthrough, useRunUiActions } from "./guide/ui-actions";

const FAILURE_KEY: Record<string, string> = {
  stopped: "errStopped", offline: "errOffline", closed: "errOffline", over_budget: "errBudget", user_cap: "errMonthCap",
  rate_limited: "errBusy", models_disabled: "errPaused", daily_limit: "errDaily", not_in_case: "errMissing",
  load: "errLoad", thread_busy: "errBusy", chat_full: "errFull", chat_limit: "errChatLimit", invalid: "errFailed",
  model_error: "errFailed",
};
const FINAL = new Set(["daily_limit", "user_cap", "not_in_case", "chat_full", "chat_limit"]);

type Chip = NonNullable<Message["suggestions"]>[number];
/** A chip's action: a route chip sends its label with the choice; a walkthrough chip starts the run with no turn. */
function Bot({ m, onAsk, fresh }: { m: Message; onAsk: (q: string, chip?: Chip) => void; fresh: boolean }) {
  const t = useT("assistant");
  // A reply's navigate / point / walkthrough actions run once, and only for a reply that arrived live in this tab.
  useRunUiActions(m.ui_actions, { key: m.id, fresh });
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
            if (text.startsWith("suggest.")) return null;
            const route = s.action?.type === "route";
            return <button key={s.key} type="button" className={route ? "is-route" : undefined} onClick={() => onAsk(text, s)}>{text}</button>;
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
      <div className="as-bot" role="status">
        <AgentAvatar size={28} state="working" />
        <p className="as-working"><span /><span /><span /><em>{said === key ? t("stageThinking") : said}</em></p>
      </div>
    </>
  );
}

function Failed({ f, onRetry }: { f: Failure; onRetry: () => void }) {
  const t = useT("assistant");
  const retryable = !FINAL.has(f.code);
  return (
    <div className={`as-fail${f.code === "stopped" ? " as-fail--quiet" : ""}`} role={f.code === "stopped" ? undefined : "alert"}>
      <span>{t(FAILURE_KEY[f.code] ?? "errFailed")}</span>
      {retryable && (f.text || f.code === "load") && <button type="button" onClick={onRetry}><Icon name="refresh" size={15} />{t("retry")}</button>}
    </div>
  );
}

/** The chat itself, shared by the sheet and the full page: transcript, working line, prompts and the composer. */
export function ChatSection({ origin, empty, booting = false }: {
  origin: "page" | "sheet"; empty: React.ReactNode; booting?: boolean;
}) {
  const t = useT("assistant");
  const router = useRouter();
  const guide = useGuideEnabled();
  const threadId = useMila((s) => s.threadId);
  const page = useCurrentPage();
  const eye = useMila((s) => s.eye);
  const seed = useMila((s) => s.draft);
  const nonce = useMila((s) => s.nonce);
  const autoSend = useMila((s) => s.autoSend);
  const chat = useThread(threadId, origin);
  const prompts = usePrompts(page?.page);
  const label = usePageLabel();
  const [draft, setDraft] = useState(seed);
  // "Ask about this" types its question once; consume it so a remount doesn't type it again.
  useEffect(() => { if (seed) mila.clearDraft(); }, [seed, nonce]);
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
  const ask = (text: string, chip?: Chip) => {
    const a = chip?.action;
    if (a?.type === "walkthrough") { startWalkthrough(a.id, a.document_id, (r) => router.push(r)); return; }
    setDraft("");
    void chat.send(text, context, a?.type === "route" ? { route_choice: { walkthrough: a.walkthrough, route: a.route } } : {});
  };
  // Words from hold to talk arrive to be sent, not only typed in.
  useEffect(() => {
    if (!autoSend || !seed.trim()) return;
    const id = setTimeout(() => ask(seed.trim()), 0);
    return () => clearTimeout(id);
  }, [nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const messages = guide ? chat.messages : chat.messages.flatMap(withoutGuide);
  const asked = new Set(chat.messages.filter((m) => m.role === "user").map((m) => m.text));
  const opening = booting || chat.loading || chat.failure?.code === "load";
  const fresh = !opening && !chat.missing && chat.messages.length === 0 && !chat.pending;
  const retry = () => { if (draft === chat.failure?.text) setDraft(""); chat.retry(context); };
  const op = chat.originPage;
  const from = op && origin === "page" && op.page !== "home"
    ? label(op.entity && op.entity.kind !== "stage" ? op : { page: op.page }) : null;

  return (
    <div className="as-chat">
      <div className="as-scroll">
        <div className="as-thread" role="log" aria-live="polite" aria-relevant="additions text">
          {from && op && (
            <p className="as-page-origin">{t("fromPage", { page: from })}
              {hrefForOrigin(op) && <Link href={hrefForOrigin(op)!}>{t("openPage")}</Link>}</p>
          )}
          {chat.missing && <p className="as-note">{t("missingChat")}</p>}
          {opening && !chat.failure && (
            <div className="as-loading" aria-label={t("opening")}>
              <Skeleton h={40} w="62%" r={20} className="as-skel-user" /><Skeleton h={72} /><Skeleton h={40} w="48%" r={20} className="as-skel-user" />
            </div>
          )}
          {fresh && empty}
          {messages.map((m) => m.role === "user"
            ? <div key={m.id} className="as-user"><p>{m.text}</p></div>
            : <Bot key={m.id} m={m} onAsk={ask} fresh={chat.fresh.has(m.id)} />)}
          {chat.pending && <Working p={chat.pending} />}
          {chat.failure && <Failed f={chat.failure} onRetry={retry} />}
          <div ref={end} />
        </div>
      </div>
      {guide && <GuideSlot />}
      <MilaComposer
        value={draft} onChange={setDraft} onSubmit={() => ask(draft)} onStop={chat.stop} busy={!!chat.pending}
        chip={origin === "sheet" && eye && withPage ? page : null} onDropChip={() => setWithPage(false)}
        prompts={fresh ? prompts.filter((p) => !asked.has(p)) : []} onPrompt={ask}
        leftToday={chat.leftToday} locked={chat.leftToday === 0}
        focusKey={`${threadId}:${nonce}`} onEscape={origin === "sheet" ? () => mila.close() : undefined}
        onDictated={(said) => setDraft((d) => (d.trim() ? `${d.trimEnd()} ${said}` : said))}
      />
    </div>
  );
}
