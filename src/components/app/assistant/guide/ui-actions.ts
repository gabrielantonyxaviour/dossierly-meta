"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { uiActionsSchema, type UiAction } from "@/lib/assistant/schema";
import { routeFor } from "@/lib/assistant/registry/pages";
import { getActivePerson, subscribePerson } from "@/lib/client/person";
import { mila } from "../store";
import { findTarget } from "./dom";
import { pointer } from "./pointer-store";
import { currentPlace, samePlace } from "./route-match";
import { walkthrough } from "./walkthrough-store";

export function readUiActions(raw: unknown): UiAction[] {
  const parsed = uiActionsSchema.safeParse(raw);
  return parsed.success ? parsed.data : [];
}

type Message = { key: string; fresh: boolean };
type IO = {
  place(): string; push(route: string): void; followChat(): void; available(target: string): boolean;
  point(target: Extract<UiAction, { type: "point" }>["target"]): void;
  start(id: string, documentId?: string): void;
};

async function waitFor(test: () => boolean, active: () => boolean) {
  const deadline = Date.now() + 8000;
  while (active()) {
    if (test()) return true;
    if (Date.now() >= deadline) break;
    await new Promise(resolve => setTimeout(resolve, Math.min(100, deadline - Date.now())));
  }
  return false;
}

/** Lives above message components: navigating away from full chat unmounts the message mid-wait. */
export function createActionRunner() {
  const seen = new Set<string>();
  let sequence = 0;
  return {
    cancel() { sequence++; },
    async run(raw: unknown, message: Message, io: IO) {
      const actions = readUiActions(raw);
      if (!actions.length || !message.key || seen.has(message.key)) return;
      seen.add(message.key);
      if (!message.fresh) return;
      const token = ++sequence;
      const active = () => token === sequence;
      let expected = io.place();
      for (const action of actions) {
        if (!active()) return;
        if (action.type === "navigate") {
          expected = action.route;
          if (!samePlace(expected, io.place())) {
            if (io.place().split(/[?#]/)[0] === "/app/chat") io.followChat();
            io.push(expected);
          }
          if (!await waitFor(() => samePlace(expected, io.place()), active)) return;
        } else if (action.type === "point") {
          const here = () => active() && samePlace(expected, io.place());
          if (!await waitFor(() => io.available(action.target), here) || !here()) return;
          io.point(action.target);
        } else if (samePlace(expected, io.place())) io.start(action.id, action.document_id);
      }
    },
  };
}
const runner = createActionRunner();
if (typeof window !== "undefined") subscribePerson(() => { runner.cancel(); pointer.clear(); });

/** A chip can also start a run from full chat, where the shell's guide layer is unmounted. */
export function startWalkthrough(id: string, documentId: string | undefined, push: (route: string) => void,
  threadId = mila.get().threadId) {
  if (walkthrough.get()) return;
  walkthrough.start(id, documentId, threadId);
  if (!walkthrough.get() || location.pathname !== "/app/chat") return;
  const route = documentId ? routeFor("letter", { id: documentId }) : routeFor("case", { tab: "documents" });
  if (route) {
    mila.open({ threadId });
    push(route);
  }
}

/** Actions that arrive live from a voice call (pointing, navigating, starting a walkthrough), run once each. */
export function runLiveActions(actions: unknown, key: string, push: (route: string) => void) {
  const thread = mila.get().threadId;
  void runner.run(actions, { key: `${getActivePerson()}:${key}`, fresh: true }, {
    place: currentPlace, push, followChat: () => mila.open({ threadId: thread }),
    available: id => !!findTarget(id), point: target => pointer.show({ target }),
    start: (id, doc) => startWalkthrough(id, doc, push, thread),
  });
}

export function useRunUiActions(actions: unknown, { key, fresh }: Message) {
  const router = useRouter();
  useEffect(() => {
    const thread = mila.get().threadId;
    void runner.run(actions, { key: key && `${getActivePerson()}:${key}`, fresh }, {
      place: currentPlace, push: route => router.push(route), followChat: () => mila.open({ threadId: thread }),
      available: id => !!findTarget(id), point: target => pointer.show({ target }),
      start: (id, doc) => startWalkthrough(id, doc, route => router.push(route), thread),
    });
  }, [actions, key, fresh, router]);
}
