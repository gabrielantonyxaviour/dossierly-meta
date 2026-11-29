"use client";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { useAnyImmersiveFlow } from "@/lib/client/immersive";
import { useActivePerson } from "../people/usePeople";
import { MilaSheet, useRoomy } from "./MilaSheet";
import { noSheet } from "./pages";
import { mila, useMila } from "./store";
import "./assistant.css";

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
  const last = useRef(person);
  useEffect(() => {
    if (last.current !== person) { last.current = person; mila.resetForPerson(); }
  }, [person]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "j" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      if (noSheet(path) || flow) return;
      e.preventDefault();
      mila.toggle();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [path, flow]);
  return null;
}

/** Mila's panel, placed by the shell inside its grid so the docked panel takes a column beside the page. */
export function MilaMount() {
  const on = useMilaEnabled();
  const path = usePathname();
  const flow = useAnyImmersiveFlow();
  if (!on || noSheet(path) || flow) return null;
  return <MilaSheet />;
}

export function MilaProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  return <Enabled.Provider value={enabled}>{children}{enabled && <Shortcuts />}</Enabled.Provider>;
}

/** Opens Mila beside the page with a question typed (from "Ask about this" on a letter or deadline). */
export const askMila = (draft: string) => mila.open({ draft });
