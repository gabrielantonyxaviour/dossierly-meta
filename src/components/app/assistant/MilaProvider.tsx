"use client";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { useAnyImmersiveFlow } from "@/lib/client/immersive";
import { useActivePerson } from "../people/usePeople";
import { getActivePerson } from "@/lib/client/person";
import { MilaSheet, useRoomy } from "./MilaSheet";
import { noSheet } from "./pages";
import { mila, useMila } from "./store";
import "./assistant.css";
import { AssistLayer } from "./guide/AssistLayer";
import { MilaCallProvider } from "./call/MilaCallProvider";
import { CallWindow } from "./call/CallWindow";

const GuideEnabled = createContext(false);
export const useGuideEnabled = () => useContext(GuideEnabled);

const Enabled = createContext(false);
/** True when Mila is on for this account (resolved on the server; the client can never turn it on). */
export const useMilaEnabled = () => useContext(Enabled);

/** Is the docked panel taking room beside the page right now (desktop, open, on a screen that has Mila)? */
export function useMilaDocked() {
  const on = useMilaEnabled();
  const open = useMila((s) => s.open);
  const desk = useRoomy();
  const path = usePathname();
  const flow = useAnyImmersiveFlow();
  return on && open && desk && !noSheet(path) && !flow;
}

function Shortcuts() {
  const path = usePathname();
  const flow = useAnyImmersiveFlow();
  const person = useActivePerson();
  const last = useRef<string | null>(null);
  useEffect(() => {
    const now = getActivePerson(); // the tab's real selection, not the hydration snapshot
    if (last.current !== null && last.current !== now) mila.resetForPerson();
    last.current = now;
  }, [person]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key?.toLowerCase() !== "j" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      if (noSheet(path) || flow) return;
      e.preventDefault();
      mila.toggle();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [path, flow]);
  return null;
}

/** Mila's pointer and walkthrough bars: on the same screens as the panel, also while the panel is closed. */
export function MilaGuideMount() {
  const on = useGuideEnabled();
  const path = usePathname();
  const flow = useAnyImmersiveFlow();
  if (!on || flow || (noSheet(path) && path !== "/app/chat")) return null;
  return <AssistLayer />;
}

/** Mila's panel, placed by the shell inside its grid so the docked panel takes a column beside the page. */
export function MilaMount() {
  const on = useMilaEnabled();
  const path = usePathname();
  const flow = useAnyImmersiveFlow();
  if (!on || noSheet(path) || flow) return null;
  return <MilaSheet />;
}

/* `?assistant=off` hides Mila for this tab (a check that the app works without her); it can only ever turn her off. */
const OFF_KEY = "dossierly:mila:off";
function readOff(): boolean {
  try {
    const q = new URLSearchParams(window.location.search).get("assistant");
    if (q === "off") sessionStorage.setItem(OFF_KEY, "1");
    if (q === "on") sessionStorage.removeItem(OFF_KEY);
    return sessionStorage.getItem(OFF_KEY) === "1";
  } catch { return false; }
}
let offCache: boolean | null = null;
const useTabOff = () => useSyncExternalStore(() => () => {}, () => (offCache ??= readOff()), () => false);

export function MilaProvider({ enabled, guide, children }: { enabled: boolean; guide: boolean; children: ReactNode }) {
  const off = useTabOff();
  const on = enabled && !off;
  return (
    <Enabled.Provider value={on}>
      <GuideEnabled.Provider value={on && guide}>
        {on ? <MilaCallProvider>{children}<Shortcuts /><CallWindow /></MilaCallProvider> : children}
      </GuideEnabled.Provider>
    </Enabled.Provider>
  );
}

/** Opens Mila beside the page with a question typed (from "Ask about this" on a letter or deadline). */
export const askMila = (draft: string) => mila.open({ draft });
