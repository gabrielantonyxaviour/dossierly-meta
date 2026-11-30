import type { CaseSnapshot } from "../case/types";
import { daysBetween } from "../case/next-step";
import { warsawDate, warsawTime } from "../case/warsaw";
import { citationsIn, type Citation } from "./guards/article-detect";
import { findAmounts, findDates, type AmountHit, type DateHit } from "./guards/detect";
import type { Block, CaseItemsBlock, LetterBlock, LawQuoteBlock, Ref } from "./schema";

export type DateSource = {
  kind: "today" | "deadline" | "document" | "appointment" | "fact" | "event" | "user" | "profile" | "engine";
  id?: string;
};
export interface LedgerDate { id: string; iso: string; source: DateSource }
export interface QuotedArticle {
  id: string; label: string; act: "KPA" | "UoC" | "OP"; article: string; paragraph?: string;
}
export type TouchedItem = CaseItemsBlock["items"][number];

const datetime = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/;
const date = /^\d{4}-\d\d-\d\d$/;

/** Trusted date tokens and case references belong to this turn and this person's snapshot. */
export class Ledger {
  readonly previews: Extract<Block, { type: "deadline_preview" }>[] = [];
  readonly userDates = new Set<string>();
  readonly dates: LedgerDate[] = [];
  readonly amounts = new Set<number>();
  private foreignAmounts = new Set<string>();
  readonly articleNumbers = new Set<string>();
  private citations: Citation[] = [];
  readonly quoted = new Map<string, QuotedArticle>();
  readonly touched: TouchedItem[] = [];
  readonly letters: LetterBlock[] = [];
  readonly lawBlocks: LawQuoteBlock[] = [];
  readonly refs: Ref[] = [];
  readonly savedRefs = new Set<string>();
  private byIso = new Map<string, LedgerDate>();
  private bySource = new Map<string, LedgerDate>();
  private byMd = new Map<string, Set<string>>();
  /** Unchecked dates can be attributed to their source. They never issue date or countdown tokens. */
  private mentioned = new Map<string, Set<DateSource["kind"]>>();

  constructor(readonly today: string) {
    this.addDate(today, { kind: "today" });
  }

  addDate(iso: string, source: DateSource): string {
    const key = JSON.stringify([iso, source.kind, source.id]);
    const previous = this.bySource.get(key);
    if (previous) return previous.id;
    const entry = { id: `d${this.dates.length}`, iso, source };
    this.dates.push(entry);
    this.bySource.set(key, entry);
    const have = this.byIso.get(iso);
    if (!have || (have.source.kind !== "deadline" && source.kind === "deadline")) this.byIso.set(iso, entry);
    const md = iso.slice(5);
    if (!this.byMd.has(md)) this.byMd.set(md, new Set());
    this.byMd.get(md)!.add(iso);
    return entry.id;
  }

  dateById(id: string): LedgerDate | undefined {
    if (!/^d(?:0|[1-9]\d*)$/.test(id)) return undefined;
    return this.dates[Number(id.slice(1))];
  }

  trusted(iso: string): LedgerDate | undefined {
    return this.byIso.get(iso);
  }

  monthDayMatches(md: string): number {
    return this.byMd.get(md)?.size ?? 0;
  }

  byMonthDay(md: string): LedgerDate | undefined {
    const isos = this.byMd.get(md);
    return isos?.size === 1 ? this.byIso.get([...isos][0]!) : undefined;
  }

  mentionedBy(hit: DateHit): "user" | "field" | undefined {
    const sources = this.mentioned.get(hit.iso ?? hit.md);
    return sources?.has("user") ? "user" : sources?.size ? "field" : undefined;
  }

  private remember(hit: DateHit, source: DateSource): void {
    const value = hit.iso ?? hit.md;
    if (!this.mentioned.has(value)) this.mentioned.set(value, new Set());
    this.mentioned.get(value)!.add(source.kind);
  }

  daysLeft(iso: string): number {
    return daysBetween(this.today, iso);
  }

  addArticleNumbers(text: string): void {
    for (const c of citationsIn(text)) {
      if (c.article) this.articleNumbers.add(c.article);
      this.citations.push(c);
    }
  }

  hasCitation(ref: Citation): boolean {
    if (ref.article && !ref.act && !ref.paragraph) return this.articleNumbers.has(ref.article);
    return [...this.citations, ...this.quoted.values()].some((known) =>
      (!ref.article || known.article === ref.article) && (!ref.act || known.act === ref.act)
      && (!ref.paragraph || known.paragraph === ref.paragraph));
  }

  addUserText(text: string): void {
    for (const hit of findDates(text.normalize("NFC"))) {
      this.remember(hit, { kind: "user" });
      if (hit.iso) this.userDates.add(hit.iso);
    }
  }

  saidByPerson(iso: string): boolean {
    return this.userDates.has(iso);
  }

  addFreeText(text: string, source: DateSource): void {
    for (const h of findDates(text.normalize("NFC"))) this.remember(h, source);
  }

  addAmountsIn(text: string): void {
    for (const a of findAmounts(text.normalize("NFC"))) {
      if (a.currency === "PLN") this.amounts.add(a.grosz);
      else this.foreignAmounts.add(`${a.currency}:${a.grosz}`);
    }
  }

  hasAmount(a: AmountHit): boolean {
    return a.currency === "PLN" ? this.amounts.has(a.grosz) : this.foreignAmounts.has(`${a.currency}:${a.grosz}`);
  }

  /** Call only on a structured date field. An invalid or partial field cannot mint a token. */
  tagDate(value: string, source: DateSource): string {
    if (datetime.test(value) && Number.isFinite(Date.parse(value))) {
      const iso = warsawDate(value);
      return `${iso} [${this.addDate(iso, source)}] ${warsawTime(value)}`;
    }
    if (!date.test(value) || findDates(value)[0]?.iso !== value) return value;
    return `${value} [${this.addDate(value, source)}]`;
  }

  /** Dates in maintained legal source notes can be tagged, including dates printed with month names. */
  addEngineText(text: string): string {
    let out = text.normalize("NFC");
    for (const h of findDates(out).reverse()) {
      if (!h.iso) continue;
      const id = this.addDate(h.iso, { kind: "engine" });
      out = out.slice(0, h.end) + ` [${id}]` + out.slice(h.end);
    }
    return out;
  }

  /** Also cover facts previously returned by a tool outside today's abbreviated prompt. */
  seedCaseDates(c: CaseSnapshot): void {
    for (const d of c.deadlines) this.addDate(d.dueDate, { kind: "deadline", id: d.id });
    for (const a of c.appointments) this.addDate(warsawDate(a.at), { kind: "appointment", id: a.id });
    for (const e of c.events) this.addDate(warsawDate(e.at), { kind: "event", id: e.id });
    for (const d of c.documents) {
      const day = d.extractedFields.dateOnLetter;
      if (d.kind === "letter" && day) this.tagDate(day, { kind: "document", id: d.id });
    }
    const d = c.profile.decision;
    const days = [c.profile.arrivalDate, c.profile.legalStayUntil, d?.deliveredOn, d?.validUntil, d?.cardCollectedOn];
    for (const day of days) {
      if (day) this.tagDate(day, { kind: "profile" });
    }
    for (const key of ["filedAt", "upoReceivedAt"] as const) {
      const fact = c.facts[key];
      if (fact) this.tagDate(fact.value, { kind: "fact", id: key });
    }
  }

  touch(item: TouchedItem): void {
    if (!this.touched.some((t) => t.collection === item.collection && t.id === item.id)) this.touched.push(item);
  }
}
