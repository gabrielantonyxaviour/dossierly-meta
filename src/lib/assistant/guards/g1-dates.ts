import { LOCALE_TAGS, type Locale } from "@/lib/i18n/locales";
import { LINE_KEYS } from "../fixed-lines";
import { findDates } from "./detect";
import { drop, keep, type Guard } from "./types";

/** A day written out in the reader's language: "14 December 2026", "14 दिसंबर 2026", "14 грудня 2026 р.". */
export function formatDay(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(LOCALE_TAGS[locale], { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${iso}T00:00:00Z`));
}

/** "in 5 days", "tomorrow", "today", in the reader's language. */
export function formatDaysLeft(days: number, locale: Locale): string {
  return new Intl.RelativeTimeFormat(LOCALE_TAGS[locale], { numeric: "auto" }).format(days, "day");
}

/**
 * G1 dates: every date in a sentence must be one the ledger holds. A ledger date is kept and written in the
 * reader's language; any other date removes its sentence and adds the "only from your letters" line once.
 */
export const g1Dates: Guard = (sentence, ctx) => {
  const hits = findDates(sentence);
  if (!hits.length) return keep(sentence);
  let out = sentence;
  for (const h of [...hits].reverse()) {
    const known = h.iso ? (ctx.ledger.hasDate(h.iso) ? h.iso : null) : ctx.ledger.byMonthDay(h.md)?.iso ?? null;
    if (!known) return drop(LINE_KEYS.dateOnly);
    out = out.slice(0, h.start) + formatDay(known, ctx.locale) + out.slice(h.end);
  }
  return keep(out);
};
