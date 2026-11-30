/*
 * Facts travel as tokens the model writes and the server renders in the reader's language: {{date:d3}} the
 * ledger date d3, {{days:d3}} how far away it is from today, {{law:kpa57.1}} an article this turn quoted. A token
 * the ledger does not know is left as it is, and guard G5 removes its sentence.
 */
import type { Locale } from "@/lib/i18n/locales";
import { formatDay, formatDaysLeft } from "./guards/g1-dates";
import type { Ledger } from "./ledger";

const TOKEN = /\{\{\s*(date|days|law)\s*:\s*([A-Za-z0-9_.]+)\s*\}\}/g;

export interface Rendered {
  text: string;
  /** Ledger dates the reply names (by token), for building countdown blocks. */
  dateIds: Set<string>;
  lawIds: Set<string>;
}

export function renderTokens(text: string, ledger: Ledger, locale: Locale): Rendered {
  const dateIds = new Set<string>();
  const lawIds = new Set<string>();
  // The relative token already carries "in"/"ago". Inside "you have ... to", use a duration instead.
  const prose = locale === "en" ? text.replace(
    /\b(you) have \{\{\s*days\s*:\s*(d\d+)\s*\}\}(?= to\b)/gi,
    (whole, who: string, id: string) => {
      const date = ledger.dateById(id);
      if (!date) return whole;
      dateIds.add(id);
      const days = ledger.daysLeft(date.iso);
      return days < 0 ? `${who} had until ${formatDay(date.iso, locale)}`
        : `${who} have ${days} ${days === 1 ? "day" : "days"}`;
    },
  ) : text;
  // {{days}} renders as a complete relative phrase ("today", "in 3 days"); drop a "from today"/"from now" the model
  // adds after it, which would read "today from today".
  const tidy = locale === "en"
    ? prose.replace(/(\{\{\s*days\s*:\s*d\d+\s*\}\})\s+from (?:today|now)\b/gi, "$1")
    : prose;
  const out = tidy.replace(TOKEN, (whole, kind: string, id: string) => {
    if (kind === "law") {
      const q = ledger.quoted.get(id.toLowerCase());
      if (!q) return whole;
      lawIds.add(q.id);
      return q.label;
    }
    const d = ledger.dateById(id);
    if (!d) return whole;
    dateIds.add(d.id);
    return kind === "date" ? formatDay(d.iso, locale) : formatDaysLeft(ledger.daysLeft(d.iso), locale);
  });
  return { text: out, dateIds, lawIds };
}
