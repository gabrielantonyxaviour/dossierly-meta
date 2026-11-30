import { LOCALE_TAGS, isLocale } from "@/lib/i18n/locales";
import type { Ledger } from "../ledger";
import { LINE_KEYS } from "../fixed-lines";
import { findDates, hasUnparsedMonth } from "./date-detect";
import { uncheckedRelative } from "./relative-dates";
import { drop, keep, type Guard } from "./types";

const formats = new Map<string, Intl.DateTimeFormat>();
const relatives = new Map<string, Intl.RelativeTimeFormat>();

export function formatDay(iso: string, locale: string): string {
  if (!formats.has(locale)) {
    formats.set(locale, new Intl.DateTimeFormat(isLocale(locale) ? LOCALE_TAGS[locale] : locale, {
      day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
    }));
  }
  return formats.get(locale)!.format(new Date(`${iso}T00:00:00Z`)).replace(/\s+р\.$/u, "");
}

export function formatDaysLeft(days: number, locale: string): string {
  if (!relatives.has(locale)) {
    const tag = isLocale(locale) ? LOCALE_TAGS[locale] : locale;
    relatives.set(locale, new Intl.RelativeTimeFormat(tag, { numeric: "auto" }));
  }
  return relatives.get(locale)!.format(days, "day");
}

function inQuote(text: string, start: number, end: number): boolean {
  return [...text.matchAll(/„[^”]*”|“[^”]*”|«[^»]*»|"[^"]*"/gu)].some((q) =>
    q.index < start && q.index + q[0].length > end);
}

const attributedToLetter = [
  /\b(?:(?:letter|document|notice) (?:says?|mentions?|lists?|states?|gives?|shows?|reads?)|according to the letter)\b/i,
  /(?:पत्र|चिट्ठी|दस्तावेज़?) (?:में|के अनुसार|कहता|बताता|बताती)/u,
  /(?:у листі|в листі|лист (?:зазначає|містить)|згідно з листом|в письме|согласно письму)/iu,
  /(?:கடிதத்தில்|கடிதத்தின்படி|என்று கடிதம்)/u,
  /(?:w piśmie|w liście|pismo (?:wskazuje|podaje)|zgodnie z pismem)/iu,
];

/** Unverified dates remain attributed. Ambiguous yearless dates are never expanded to an arbitrary year. */
export function guardDates(sentence: string, ledger: Ledger, locale: string) {
  const hits = findDates(sentence);
  let out = sentence, remaining = sentence;
  let typed = false;
  for (const h of hits.reverse()) {
    const known = h.iso ? ledger.trusted(h.iso) : ledger.byMonthDay(h.md);
    const ambiguous = !h.iso && ledger.monthDayMatches(h.md) > 1;
    if (!known && !ambiguous) {
      const source = ledger.mentionedBy(h);
      if (source === "user") typed = true;
      else if (source !== "field" || !(inQuote(sentence, h.start, h.end) || attributedToLetter.some(re =>
        re.test(sentence)))) return drop(LINE_KEYS.dateOnly);
    }
    remaining = remaining.slice(0, h.start) + " " + remaining.slice(h.end);
    if (!known || inQuote(sentence, h.start, h.end)) continue;
    const tail = out.slice(h.end);
    const suffix = /^\s+[rр]\.(\.)?/u.exec(tail);
    const end = suffix ? h.end + suffix[0].length : h.end;
    const finalDot = suffix && end === out.length || h.text.endsWith(".") && h.end === out.length;
    const replacement = formatDay(known.iso, locale) + (finalDot ? "." : "");
    out = out.slice(0, h.start) + replacement + out.slice(end);
  }
  if (hasUnparsedMonth(remaining) || uncheckedRelative(remaining, ledger, locale, formatDaysLeft)) {
    return drop(LINE_KEYS.dateOnly);
  }
  return keep(out, typed ? LINE_KEYS.typedDate : undefined);
}

export const g1Dates: Guard = (sentence, ctx) => guardDates(sentence, ctx.ledger, ctx.locale);
