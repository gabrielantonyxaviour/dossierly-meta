"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "@/lib/i18n/client";
import { useActivePerson } from "../people/usePeople";
import { assistantApi, runTurn, type Final, type Message, type OriginPage, type TurnInput } from "./api";
import { mila, type PageContext } from "./store";
import { useGuideEnabled } from "./MilaProvider";
import { visibleTargets } from "./guide/dom";
import { walkthrough } from "./guide/walkthrough-store";

export type Pending = { text: string; stage: { key: string; params?: Record<string, string> } | null };
export type Failure = { code: string; text: string };
export type TurnExtra = Pick<TurnInput, "route_choice" | "walkthrough">;

/* A turn that outlived the section that sent it (the sheet closed mid-answer): the next open reads the chat after it saves. */
let settling: Promise<unknown> | null = null;

/*
 * One chat with Mila: loads the saved messages for the open chat, sends a turn, stops it, retries it.
 * A reply that arrives after the person switched (or opened another chat) is dropped, never shown in the wrong case.
 */
export function useThread(threadId: string | null, origin: "page" | "sheet") {
  const locale = useLocale();
  const person = useActivePerson();
  const guide = useGuideEnabled();
  const [messages, setMessages] = useState<Message[]>([]);
  const [shownId, setShownId] = useState<string | null>(null);
  const [originPage, setOriginPage] = useState<OriginPage | null>(null);
  const [missing, setMissing] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [leftToday, setLeftToday] = useState<number | null>(null);
  const [again, setAgain] = useState(0);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  const gen = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const shown = useRef<string | null>(null);

  // Another chat or another person: forget what was on screen before anything else renders.
  const key = `${person}|${threadId ?? ""}`;
  const [seenKey, setSeenKey] = useState(key);
  if (seenKey !== key) {
    setSeenKey(key);
    setPending(null); setFailure(null); setMissing(false);
    if (threadId !== shownId) { setMessages([]); setShownId(null); setOriginPage(null); }
  }

  // A dead instance never touches the store or state again.
  useEffect(() => () => { gen.current += 1; }, []);

  useEffect(() => {
    gen.current += 1;
    abort.current?.abort();
    if (!threadId) { shown.current = null; return; }
    if (shown.current === threadId) return;
    shown.current = null; // the earlier chat is off screen: coming back to it must read it again
    const mine = gen.current;
    (settling ?? Promise.resolve())
      .then(() => assistantApi.thread(threadId))
      .then((r) => {
        if (gen.current !== mine) return;
        shown.current = threadId; setMessages(r.messages); setShownId(threadId); setOriginPage(r.thread.originPage);
      })
      .catch((e: { status?: number }) => {
        if (gen.current !== mine) return;
        if (e.status === 404) setMissing(true); // only a 404 forgets the chat
        else setFailure({ code: "load", text: "" });
      });
  }, [threadId, person, again]);

  // Something saved a message server-side (a finished walkthrough): read the open chat again.
  useEffect(() => {
    const on = () => { shown.current = null; setAgain((n) => n + 1); };
    window.addEventListener("dossierly:mila-thread-refresh", on);
    return () => window.removeEventListener("dossierly:mila-thread-refresh", on);
  }, []);

  useEffect(() => {
    let live = true;
    assistantApi.status().then((s) => { if (live) setLeftToday(s.leftToday); }).catch(() => {});
    return () => { live = false; };
  }, [person]);

  const loading = !!threadId && shownId !== threadId && !missing && failure?.code !== "load";

  const send = useCallback(async (text: string, page: PageContext | null, extra: TurnExtra = {}) => {
    const clean = text.trim();
    if (!clean || pending) return;
    const mine = gen.current;
    const walk = guide && walkthrough.get();
    const ctl = new AbortController();
    abort.current = ctl;
    setFailure(null);
    setPending({ text: clean, stage: null });
    const run = runTurn({
      thread_id: missing ? undefined : threadId ?? undefined, text: clean, origin, mode: "chat", locale,
      page_context: page ? { ...page, targets: guide ? visibleTargets() : undefined } : undefined,
      ...(walk ? { walkthrough: { id: walk.id, step: walk.step } } : {}), ...(guide ? extra : {}),
    }, { stage: (k, params) => { if (gen.current === mine) setPending({ text: clean, stage: { key: k, params } }); } },
    ctl.signal);
    const done = run.then(() => null, () => null);
    settling = done;
    void done.then(() => { if (settling === done) settling = null; });
    try {
      const final: Final = await run;
      if (gen.current !== mine) return;
      // The sample case saves nothing ("sample"): keep the reply on screen, never treat it as a saved chat.
      const tid = final.thread_id === "sample" ? threadId : final.thread_id;
      const now = new Date().toISOString();
      const [userId, botId] = final.message_ids;
      setMessages((m) => [...(missing ? [] : m),
        { id: userId ?? `u${Date.now()}`, role: "user", text: clean, page: page?.page, createdAt: now },
        { id: botId ?? `a${Date.now()}`, role: "assistant", text: final.text, blocks: final.blocks, refs: final.refs,
          suggestions: final.suggestions, ui_actions: final.ui_actions, createdAt: now }]);
      setMissing(false);
      if (botId) setFresh((s) => new Set(s).add(botId));
      shown.current = tid;
      setShownId(tid);
      if (tid !== threadId) mila.setThread(tid);
      if (final.left_today !== undefined) setLeftToday(final.left_today);
      setPending(null);
      window.dispatchEvent(new Event("dossierly:mila-threads"));
    } catch (e) {
      if (gen.current !== mine) return;
      const err = e as { name?: string; code?: string; leftToday?: number };
      const code = err.name === "AbortError" ? "stopped" : (err.code ?? "failed");
      setPending(null);
      if (code === "not_in_case") setMissing(true);
      if (code === "daily_limit") setLeftToday(0);
      else if (typeof err.leftToday === "number") setLeftToday(err.leftToday);
      setFailure({ code, text: clean });
      window.dispatchEvent(new Event("dossierly:mila-threads"));
    }
  }, [threadId, origin, locale, pending, missing, guide]);

  const stop = useCallback(() => abort.current?.abort(), []);
  const retry = useCallback((page: PageContext | null) => {
    if (failure?.code === "load") { setFailure(null); setAgain((n) => n + 1); return; }
    const text = failure?.text;
    if (text) void send(text, page);
  }, [failure, send]);

  return { messages, loading, missing, pending, failure, leftToday, originPage, fresh, send, stop, retry,
    clearFailure: () => setFailure(null) };
}
