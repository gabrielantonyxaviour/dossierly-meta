/*
 * The ledger of one turn: every date, amount and article Mila is allowed to say, with where it came from. It is
 * seeded from the person's own case, from this turn's tool results (the legal engines and the stored case), and
 * from what the person typed. A date the model writes that is not here is removed by guard G1. Dates reach the
 * model tagged `2026-12-14 [d3]`, and the model answers with the token {{date:d3}}, which the server renders.
 */
import { warsawDate, warsawTime } from "../case/warsaw";
import { daysBetween } from "../case/next-step";
import { findAmounts, findArticleRefs, findDates, normaliseDigits } from "./guards/detect";
import type { CaseItemsBlock, LetterBlock, LawQuoteBlock, Ref } from "./schema";

export type DateSource = {
  kind: "today" | "deadline" | "document" | "appointment" | "fact" | "event" | "user" | "profile" | "engine";
  id?: string;
};
export interface LedgerDate { id: string; iso: string; source: DateSource }
export interface QuotedArticle { id: string; label: string; act: "KPA" | "UoC" | "OP"; article: string; paragraph?: string }
export type TouchedItem = CaseItemsBlock["items"][number];

const DATETIME = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})/g;
const PLAIN = /(?<![\d-])\d{4}-\d{2}-\d{2}(?![\d]|\s*\[d\d+\])/g;

export class Ledger {
  readonly dates: LedgerDate[] = [];
  readonly amounts = new Set<number>();
  readonly articleNumbers = new Set<string>();
  readonly quoted = new Map<string, QuotedArticle>();
  readonly touched: TouchedItem[] = [];
  readonly letters: LetterBlock[] = [];
  readonly lawBlocks: LawQuoteBlock[] = [];
  readonly refs: Ref[] = [];
  /** Ids of saved things this turn created. Nothing writes in this slice, so it stays empty. */
  readonly savedRefs = new Set<string>();
  private byIso = new Map<string, LedgerDate>();

  constructor(readonly today: string) {
    this.addDate(today, { kind: "today" });
  }

  addDate(iso: string, source: DateSource): string {
    const have = this.byIso.get(iso);
    if (have) return have.id;
    const entry: LedgerDate = { id: `d${this.dates.length}`, iso, source };
    this.dates.push(entry);
    this.byIso.set(iso, entry);
    return entry.id;
  }

  dateById(id: string): LedgerDate | undefined {
    return this.dates.find((d) => d.id === id);
  }

  hasDate(iso: string): boolean {
    return this.byIso.has(iso);
  }

  /** The first ledger date with this month and day (a date the writer gave without a year). */
  byMonthDay(md: string): LedgerDate | undefined {
    return this.dates.find((d) => d.iso.slice(5) === md);
  }

  daysLeft(iso: string): number {
    return daysBetween(this.today, iso);
  }

  addArticleNumbers(text: string): void {
    for (const n of findArticleRefs(text)) this.articleNumbers.add(n);
  }

  /** What the person typed counts as theirs: dates, zloty amounts and article numbers in their own words. */
  addUserText(text: string): void {
    for (const h of findDates(text)) if (h.iso) this.addDate(h.iso, { kind: "user" });
    for (const a of findAmounts(text)) this.amounts.add(a.grosz);
    this.addArticleNumbers(normaliseDigits(text));
  }

  /** Amounts found in case text (a letter's fields, fee lines) are ledger amounts. */
  addAmountsIn(text: string): void {
    for (const a of findAmounts(text)) this.amounts.add(a.grosz);
  }

  /** Tags every date in `text` with its ledger id, registering it with `source`. Dates in datetimes use Warsaw time. */
  tag(text: string, source: DateSource): string {
    const withTimes = text.replace(DATETIME, (m) => {
      const iso = warsawDate(m);
      return `${iso} [${this.addDate(iso, source)}] ${warsawTime(m)}`;
    });
    return withTimes.replace(PLAIN, (iso) => `${iso} [${this.addDate(iso, source)}]`);
  }

  touch(item: TouchedItem): void {
    if (!this.touched.some((t) => t.collection === item.collection && t.id === item.id)) this.touched.push(item);
  }
}
