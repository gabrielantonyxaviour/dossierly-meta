"use client";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useDesk } from "../MilaSheet";
import { mila, useMila } from "../store";
import { useWalkthroughEngine } from "./engine";
import { useWalkthrough } from "./walkthrough-store";
import { Pointer } from "./Pointer";
import { StepCard, type StepCardActions, type StepCardView } from "./StepCard";
import "./guide.css";

/*
 * Mila's guide on the page: the pointer, and the one step card of a walkthrough. The engine runs once here; the card
 * shows inside the chat when Mila is open beside the page, else as a top bar (phones) or a floating bar (desktop).
 */
type Card = { view: StepCardView; act: StepCardActions } | null;
let card: Card = null;
const listeners = new Set<() => void>();
const publish = (next: Card) => {
  if (next?.view === card?.view && next?.act === card?.act) return;
  card = next;
  for (const l of listeners) l();
};
const useCard = () => useSyncExternalStore(
  (l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => card, () => null);

/** Where the step card goes right now. */
function useCardPlace(): "chat" | "top" | "float" {
  const path = usePathname();
  const open = useMila((s) => s.open);
  const snap = useMila(mila.effectiveSnap);
  const desk = useDesk();
  if (path === "/app/chat" || path.startsWith("/app/chat/")) return "chat";
  if (desk) return open ? "chat" : "float";
  return open && (snap === "half" || snap === "full") ? "chat" : "top";
}

export function AssistLayer() {
  const { view, act, pointer } = useWalkthroughEngine();
  const run = useWalkthrough();
  const had = useRef(false);
  // When a run ends: the sheet comes back, and the chat re-reads its messages so "Walked through" shows at once.
  useEffect(() => {
    if (run) { had.current = true; return; }
    if (!had.current) return;
    had.current = false;
    mila.restore();
    window.dispatchEvent(new Event("dossierly:mila-thread-refresh"));
  }, [run]);
  const place = useCardPlace();
  const over = useSyncExternalStore(
    (l) => { const o = new MutationObserver(l); o.observe(document.body, { childList: true, subtree: false }); return () => o.disconnect(); },
    () => !!document.querySelector(".ui-sheet-root, .ui-pop-sheet"), () => false);
  useEffect(() => { publish(view ? { view, act } : null); }, [view, act]);
  useEffect(() => () => publish(null), []);
  return (
    <>
      <Pointer view={pointer} />
      {view && place !== "chat" && (
        <div className={`gd-bar gd-bar--${place}${over ? " is-over" : ""}`} data-assist-step-bar={place}>
          <StepCard view={view} act={act} compact={place === "top"} />
        </div>
      )}
    </>
  );
}

/** The step card inside the chat, above the composer, while Mila is open beside the page. */
export function GuideSlot() {
  const c = useCard();
  const place = useCardPlace();
  if (!c || place !== "chat") return null;
  return <div className="gd-slot"><StepCard view={c.view} act={c.act} /></div>;
}
