"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { getActivePerson, subscribePerson } from "@/lib/client/person";
import { useT } from "@/lib/i18n/client";
import { useCaseData } from "../../shell/case-data";
import { mila } from "../store";
import { currentPlace } from "./route-match";
import { createStepSession } from "./step-session";
import { usePointer } from "./use-pointer";
import { useWalkthrough, type Run } from "./walkthrough-store";
import type { StepCardActions, StepCardView } from "./StepCard";
export { usePointer } from "./use-pointer";

export async function postProgress(run: Run, steps: number) {
  const res = await fetch("/api/assistant/progress", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ walkthrough_id: run.id, steps, thread_id: run.threadId ?? undefined,
      saved_ref: run.answer?.ref }) });
  return res.ok;
}

export function useWalkthroughEngine() {
  const run = useWalkthrough(), pointer = usePointer(), router = useRouter(), t = useT("assistant");
  const person = useSyncExternalStore(subscribePerson, getActivePerson, () => "");
  const { snapshot } = useCaseData();
  const data = useRef(snapshot);
  useEffect(() => { data.current = snapshot; }, [snapshot]);
  const [card, setCard] = useState<{ run: Run; view: StepCardView; notice?: boolean } | null>(null);
  useEffect(() => subscribePerson(() => setCard(null)), []);
  const session = useRef<ReturnType<typeof createStepSession> | null>(null);
  useEffect(() => {
    if (!run) return;
    const step = createStepSession(run, { t, progress: postProgress, place: currentPlace, snapshot: () => data.current,
      push(route) {
        if (location.pathname === "/app/chat") mila.open({ threadId: run.threadId });
        router.push(route);
      }, draw: view => setCard({ run, view }), notice: (_, view) => setCard({ run, view, notice: true }) });
    session.current = step;
    step.tick();
    const timer = setInterval(step.tick, 150);
    return () => { clearInterval(timer); step.dispose(); session.current = null; };
  }, [run, router, t]);
  const act: StepCardActions = {
    onBack: () => session.current?.actions.onBack(), onNext: () => session.current?.actions.onNext(),
    onSkip: () => session.current?.actions.onSkip(), onTakeBack: () => session.current?.actions.onTakeBack(),
    onEnd: () => { session.current?.actions.onEnd(); setCard(null); }, onShow: () => session.current?.actions.onShow(),
  };
  const view = card && card.run.person === person && (card.run === run || (!run && card.notice)) ? card.view : null;
  return { view, act, pointer };
}
