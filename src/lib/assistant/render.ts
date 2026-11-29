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
  const out = text.replace(TOKEN, (whole, kind: string, id: string) => {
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
