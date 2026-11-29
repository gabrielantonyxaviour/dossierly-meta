/*
 * Finds dates, zloty amounts and article references in free text, in English, Hindi, Ukrainian, Tamil and Polish.
 * Used by the ledger (what the person typed) and by guards G1, G6 and G7 (what the model wrote). Pure and
 * deterministic. Devanagari and Tamil digits are turned into ASCII one for one, so offsets stay valid.
 */
import { MONTH_NAMES } from "./months";

const DIGITS: Record<string, string> = {};
for (let i = 0; i < 10; i++) {
  DIGITS[String.fromCodePoint(0x0966 + i)] = String(i); // Devanagari
  DIGITS[String.fromCodePoint(0x0be6 + i)] = String(i); // Tamil
  DIGITS[String.fromCodePoint(0x0660 + i)] = String(i); // Arabic-Indic
}

export const normaliseDigits = (s: string): string => s.replace(/[٠-٩०-९௦-௯]/g, (c) => DIGITS[c] ?? c);

export interface DateHit { start: number; end: number; iso: string | null; md: string; text: string }

const monthIndex = new Map<string, number>();
for (const [month, names] of MONTH_NAMES.entries()) for (const n of names) monthIndex.set(n.toLowerCase(), month + 1);
const MONTH_RE = [...monthIndex.keys()].sort((a, b) => b.length - a.length)
  .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");

const pad = (n: number) => String(n).padStart(2, "0");
const valid = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y || 2000, m, 0)).getUTCDate();
};

const ISO = /(?<![\d./-])(\d{4})-(\d{2})-(\d{2})(?!\d)/g;
const DMY = /(?<![\d./-])(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?![\d])/g;
const DAY_MONTH = new RegExp(
  `(?<![\\d])(\\d{1,2})(?:st|nd|rd|th|\\.|-?го|-?е)?\\s*(?:of\\s+)?(${MONTH_RE})(?![\\p{L}])(?:\\.?,?\\s*(\\d{4})(?!\\d))?`, "giu");
const MONTH_DAY = new RegExp(
  `(?<![\\p{L}])(${MONTH_RE})(?![\\p{L}])\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)(?:,?\\s*(\\d{4})(?!\\d))?`, "giu");

const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));

/** Every date written in the text, as an ISO date (or a month-day when the year is missing), without overlaps. */
export function findDates(input: string): DateHit[] {
  const text = normaliseDigits(input);
  const hits: DateHit[] = [];
  const add = (m: RegExpMatchArray, y: number | null, mo: number, d: number) => {
    if (!valid(y ?? 0, mo, d)) return;
    const start = m.index ?? 0;
    hits.push({ start, end: start + m[0].length, iso: y ? `${y}-${pad(mo)}-${pad(d)}` : null, md: `${pad(mo)}-${pad(d)}`, text: input.slice(start, start + m[0].length) });
  };
  for (const m of text.matchAll(ISO)) add(m, Number(m[1]), Number(m[2]), Number(m[3]));
  for (const m of text.matchAll(DMY)) add(m, year(m[3]!), Number(m[2]), Number(m[1]));
  for (const m of text.matchAll(DAY_MONTH)) add(m, m[3] ? Number(m[3]) : null, monthIndex.get(m[2]!.toLowerCase()) ?? 0, Number(m[1]));
  for (const m of text.matchAll(MONTH_DAY)) add(m, m[3] ? Number(m[3]) : null, monthIndex.get(m[1]!.toLowerCase()) ?? 0, Number(m[2]));
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  return hits.filter((h, i) => !hits.slice(0, i).some((p) => h.start < p.end && h.end > p.start));
}

export interface AmountHit { start: number; end: number; grosz: number; text: string }

const CUR = "(?:zł|zl|pln|złotych|złote|złotego|złoty|злотих|злотий|злотих|зл|ज़्लॉटी|ज़्लोटी|ज्लॉटी|ஸ்லோட்டி|ஸ்லோடி)";
const NUM = "\\d{1,3}(?:[ \\u00a0.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?";
const AMOUNT_AFTER = new RegExp(`(?<![\\d.,])(${NUM})\\s*${CUR}(?![\\p{L}])`, "giu");
const AMOUNT_BEFORE = new RegExp(`(?<![\\p{L}])(?:pln|zł)\\s*(${NUM})(?![\\d])`, "giu");

export function toGrosz(raw: string): number | null {
  let s = raw.replace(/[\s ]/g, "");
  const comma = s.lastIndexOf(","), dot = s.lastIndexOf(".");
  const last = Math.max(comma, dot);
  const decimals = last >= 0 ? s.length - last - 1 : 0;
  if (last >= 0 && decimals <= 2) s = s.slice(0, last).replace(/[.,]/g, "") + "." + s.slice(last + 1);
  else s = s.replace(/[.,]/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export function findAmounts(input: string): AmountHit[] {
  const text = normaliseDigits(input);
  const out: AmountHit[] = [];
  for (const re of [AMOUNT_AFTER, AMOUNT_BEFORE]) {
    for (const m of text.matchAll(re)) {
      const grosz = toGrosz(m[1]!);
      if (grosz !== null) out.push({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length, grosz, text: input.slice(m.index ?? 0, (m.index ?? 0) + m[0].length) });
    }
  }
  return out;
}

const ARTICLE = [
  /(?<![\p{L}])(?:art(?:icle|ykuł|ykule|ykułu)?)\.?\s*(\d{1,3}[a-z]?)(?![\p{L}\d])/giu,
  /(?<![\p{L}])(?:ст(?:аття|атті|атті|атей|\.)?)\s*(\d{1,3}[а-яa-z]?)(?![\p{L}\d])/giu,
  /(?:अनुच्छेद|धारा)\s*(\d{1,3}[a-z]?)(?![\p{L}\d])/giu,
  /(?:பிரிவு|சட்டப்பிரிவு)\s*(\d{1,3}[a-z]?)(?![\p{L}\d])/giu,
];

/** Article numbers named in the text ("art. 57", "статті 57", "अनुच्छेद 57", "பிரிவு 57"), lower case. */
export function findArticleRefs(input: string): string[] {
  const text = normaliseDigits(input);
  return ARTICLE.flatMap((re) => [...text.matchAll(re)].map((m) => m[1]!.toLowerCase()));
}
