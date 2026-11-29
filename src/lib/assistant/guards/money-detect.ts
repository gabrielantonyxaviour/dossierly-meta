import { normaliseDigits } from "./digits";

export interface AmountHit { start: number; end: number; grosz: number; currency: string; text: string }
const pln = [
  "złotych", "złotego", "złot[eiy]", "zlotys?", "zlotych", "pln", "zł", "zl", "злот[иы]х", "злотий", "злоті", "зл",
  "ज़्लॉटी", "ज़्लोटी", "ज्लॉटी", "ज़्लोती", "ज़्लॉती", "ज़्वॉटी", "ஸ்லோட்டி", "ஸ்லோடி", "ஸ்லாட்டி", "ஸ்வாட்டி",
].join("|");
const foreign = "eur(?:os?)?|usd|gbp|€|\\$|£";
const num = "(?:\\d{1,3}(?:[ \\u00a0.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)";
const after = new RegExp(`(?<![\\d.,])(?<number>${num})\\s*(?<currency>${pln}|${foreign})(?![\\p{L}\\p{M}])`, "giu");
const before = new RegExp(`(?<![\\p{L}\\p{M}])(?<currency>pln|zł|${foreign})\\s*(?<number>${num})(?!\\d)`, "giu");

function currencyOf(raw: string): string {
  if (/^(?:eur|€)/i.test(raw)) return "EUR";
  if (/^(?:usd|\$)/i.test(raw)) return "USD";
  if (/^(?:gbp|£)/i.test(raw)) return "GBP";
  return "PLN";
}

export function toGrosz(raw: string): number | null {
  let s = raw.replace(/\s/g, "");
  const last = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
  if (last >= 0 && s.length - last - 1 <= 2) s = s.slice(0, last).replace(/[.,]/g, "") + "." + s.slice(last + 1);
  else s = s.replace(/[.,]/g, "");
  const n = Math.round(Number(s) * 100);
  return Number.isSafeInteger(n) ? n : null;
}

export function findAmounts(input: string): AmountHit[] {
  const text = normaliseDigits(input);
  const out: AmountHit[] = [];
  for (const re of [after, before]) {
    for (const m of text.matchAll(re)) {
      const grosz = toGrosz(m.groups!.number!);
      if (grosz === null) continue;
      const start = m.index, end = start + m[0].length;
      out.push({ start, end, grosz, currency: currencyOf(m.groups!.currency!), text: input.slice(start, end) });
    }
  }
  return out;
}
