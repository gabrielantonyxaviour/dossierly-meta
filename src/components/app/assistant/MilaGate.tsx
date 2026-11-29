"use client";
import type { ReactNode } from "react";
import { MilaPage } from "./MilaPage";
import { useMilaEnabled } from "./MilaProvider";

export function MilaGate({ fallback }: { fallback: ReactNode }) {
  return useMilaEnabled() ? <MilaPage /> : <>{fallback}</>;
}
