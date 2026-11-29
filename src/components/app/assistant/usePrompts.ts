"use client";
import { useT } from "@/lib/i18n/client";

/** Three starter questions per screen, from the page registry's prompt keys (assistant.prompt.<page>.1..3). */
export function usePrompts(page: string | undefined): string[] {
  const t = useT("assistant");
  const id = page ?? "other";
  const out: string[] = [];
  for (const n of [1, 2, 3]) {
    const key = `prompt.${id}.${n}`;
    const text = t(key);
    out.push(text === key ? t(`prompt.other.${n}`) : text);
  }
  return out.filter((p) => !p.startsWith("prompt."));
}

/** The chip's words: the screen's name, plus the item on it when there is one ("Letter · Wezwanie, 12 Nov"). */
export function usePageLabel() {
  const t = useT("assistant");
  return (page: { page: string; label?: string } | null) => {
    if (!page) return "";
    const key = `page.${page.page}`;
    const name = t(key) === key ? t("page.other") : t(key);
    return page.label && page.label !== name ? `${name} · ${page.label}` : name;
  };
}
