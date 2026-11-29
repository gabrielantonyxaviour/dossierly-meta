"use client";
import { useCallback } from "react";
import { AgentAvatar, Button } from "@/components/ui";
import { useT } from "@/lib/i18n/client";

export type StepCardView = {
  title: string; n: number; total: number; say: string;
  /** "That opened Tasks. This step is on Documents." after a wrong turn. */
  wrongTurn?: string | null;
  /** The saved count, from the app's own response (never model text). */
  result?: { due: string; rule?: string | null } | null;
  canBack: boolean; canSkip: boolean;
  /** confirm and manual steps show Next; a confirm step's Next says the pre-filled answer is right. */
  next?: "next" | "confirm" | "done" | null;
};
export type StepCardActions = {
  onBack: () => void; onShow: () => void; onSkip: () => void; onNext: () => void; onEnd: () => void; onTakeBack: () => void;
};

/*
 * The app's popovers close on any document pointerdown. A tap on the step card must never close the calendar the step
 * points at (lesson 29), so the card stops those events natively before they reach the document.
 */
function useShield() {
  return useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const stop = (e: Event) => e.stopPropagation();
    for (const type of ["pointerdown", "mousedown", "touchstart", "focusin"]) el.addEventListener(type, stop);
  }, []);
}

/** One step of a walkthrough: progress, the instruction, and the person's controls. Mila never taps for them. */
export function StepCard({ view, act, compact }: { view: StepCardView; act: StepCardActions; compact?: boolean }) {
  const t = useT("assistant");
  const shield = useShield();
  const { n, total } = view;
  return (
    <section ref={shield} className="gd-card" data-assist-ui="" aria-label={view.title}>
      <div className="gd-segs" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => <span key={i} className={i + 1 < n ? "is-done" : i + 1 === n ? "is-now" : ""} />)}
      </div>
      <div className="gd-head">
        <AgentAvatar size={22} state="still" />
        <span>{view.title} · {t("guide.step_of", { n, total })}</span>
      </div>
      <p key={`${n}:${view.wrongTurn ?? ""}`} className={`gd-say${view.wrongTurn ? " gd-say--warn" : ""}`} aria-live="polite">
        {view.wrongTurn ?? view.say}
      </p>
      {view.result && (
        <div className="gd-result">
          <b>{t("guide.finished", { date: view.result.due })}</b>
          {view.result.rule && <small>{t("guide.finished_rule", { rule: view.result.rule })}</small>}
        </div>
      )}
      <div className="gd-actions">
        {view.wrongTurn
          ? <Button size="sm" variant="primary" onClick={act.onTakeBack}>{t("guide.take_me_back")}</Button>
          : <>
              {view.canBack && <Button size="sm" variant="ghost" onClick={act.onBack}>{t("guide.back")}</Button>}
              {!compact && <Button size="sm" variant="ghost" onClick={act.onShow}>{t("guide.show_me")}</Button>}
            </>}
        <span className="gd-grow" />
        {view.canSkip && !view.wrongTurn && <Button size="sm" variant="ghost" onClick={act.onSkip}>{t("guide.skip")}</Button>}
        {view.next && !view.wrongTurn && (
          <Button size="sm" variant="primary" onClick={act.onNext}>
            {view.next === "done" ? t("guide.done") : view.next === "confirm" ? t("guide.next_default") : t("guide.next")}
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={act.onEnd}>{t("guide.end")}</Button>
      </div>
    </section>
  );
}
