"use client";
import { useEffect, useSyncExternalStore } from "react";

/* How many full-screen flows are open (camera, photo check). Mila hides while any is; the UI kit only reports. */
let open = 0;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

export function useImmersiveFlow(active = true) {
  useEffect(() => {
    if (!active) return;
    open += 1; emit();
    return () => { open -= 1; emit(); };
  }, [active]);
}

export const useAnyImmersiveFlow = () => useSyncExternalStore(
  (l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => open > 0, () => false);
