"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { mila, useMila, type PageContext } from "./store";
import { routePage } from "./pages";

/** A screen tells Mila what it shows: ids only. The server re-reads the item from this person's case. */
export function useAssistPage(ctx: PageContext | null) {
  const path = usePathname();
  const key = ctx ? `${ctx.page}|${ctx.entity?.kind ?? ""}|${ctx.entity?.id ?? ""}|${ctx.label ?? ""}` : "";
  useEffect(() => {
    if (!ctx) return;
    mila.setPage(path, ctx);
    return () => mila.setPage(path, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key covers ctx
  }, [path, key]);
}

/** What the chip shows on the current screen: the screen's own context, else the route's page id. */
export function useCurrentPage(): PageContext {
  const path = usePathname();
  const stored = useMila((s) => s.page);
  return stored && stored.path === path ? stored.ctx : { page: routePage(path) };
}
