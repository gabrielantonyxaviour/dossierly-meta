"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "@/lib/i18n/client";
import { announceCaseChange } from "../shell/case-data";
import { useActivePerson } from "../people/usePeople";
import { assistantApi, runTurn, type Final, type Message } from "./api";
import { mila, type PageContext } from "./store";

export type Pending = { text: string; stage: { key: string; params?: Record<string, string> } | null };
export type Failure = { code: string; text: string };

/*
 * One chat with Mila: loads the saved messages for the open chat, sends a turn, stops it, retries it.
 * A reply that arrives after the person switched (or opened another chat) is dropped, never shown in the wrong case.
 */
export function useThread(threadId: string | null, origin: "page" | "sheet") {
  const locale = useLocale();
  const person = useActivePerson();
  const [messages, setMessages] = useState<Message[]>([]);
  const [shownId, setShownId] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [leftToday, setLeftToday] = useState<number | null>(null);
  const gen = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const shown = useRef<string | null>(null);

  // Another chat or another person: forget what was on screen before anything else renders.
  const key = `${person}|${threadId ?? ""}`;
  const [seenKey, setSeenKey] = useState(key);
  if (seenKey !== key) {
    setSeenKey(key);
    setPending(null); setFailure(null); setMissing(false);
    if (threadId !== shownId) { setMessages([]); setShownId(null); }
  }

  useEffect(() => {
    gen.current += 1;
    abort.current?.abort();
    if (!threadId) { shown.current = null; return; }
    if (shown.current === threadId) return;
    const mine = gen.current;
    assistantApi.thread(threadId)
      .then((r) => {
        if (gen.current !== mine) return;
        shown.current = threadId; setMessages(r.messages); setShownId(threadId);
      })
      .catch((e: { status?: number }) => {
        if (gen.current !== mine) return;
        if (e.status === 404) setMissing(true); // only a 404 forgets the chat
        else setFailure({ code: "load", text: "" });
      });
  }, [threadId, person]);
  const loading = !!threadId && shownId !== threadId && !missing && !failure;

  const send = useCallback(async (text: string, page: PageContext | null) => {
    const clean = text.trim();
    if (!clean || pending) return;
    const mine = gen.current;
    const ctl = new AbortController();
    abort.current = ctl;
    setFailure(null);
    setPending({ text: clean, stage: null });
    try {
      const final: Final = await runTurn({
        thread_id: threadId ?? undefined, text: clean, origin, mode: "chat", locale,
        page_context: page ?? undefined,
      }, { stage: (key, params) => { if (gen.current === mine) setPending({ text: clean, stage: { key, params } }); } },
      ctl.signal);
      if (gen.current !== mine) return;
      const now = new Date().toISOString();
      const [userId, botId] = final.message_ids;
      setMessages((m) => [...m,
        { id: userId ?? `u${Date.now()}`, role: "user", text: clean, page: page?.page, createdAt: now },
        { id: botId ?? `a${Date.now()}`, role: "assistant", text: final.text, blocks: final.blocks, refs: final.refs,
          suggestions: final.suggestions, createdAt: now }]);
      shown.current = final.thread_id;
      setShownId(final.thread_id);
      if (final.thread_id !== threadId) mila.setThread(final.thread_id);
      if (final.left_today !== undefined) setLeftToday(final.left_today);
      setPending(null);
      window.dispatchEvent(new Event("dossierly:mila-threads"));
      if (final.blocks?.length) announceCaseChange();
    } catch (e) {
      if (gen.current !== mine) return;
      const err = e as { name?: string; code?: string };
      setPending(null);
      setFailure({ code: err.name === "AbortError" ? "stopped" : (err.code ?? "failed"), text: clean });
    }
  }, [threadId, origin, locale, pending]);

  const stop = useCallback(() => abort.current?.abort(), []);
  const retry = useCallback((page: PageContext | null) => {
    const text = failure?.text;
    if (text) void send(text, page);
  }, [failure, send]);

  return { messages, loading, missing, pending, failure, leftToday, send, stop, retry,
    clearFailure: () => setFailure(null) };
}
