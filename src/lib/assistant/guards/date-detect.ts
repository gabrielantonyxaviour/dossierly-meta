import { normaliseDigits } from "./digits";
import { MONTH_NAMES } from "./months";

export interface DateHit { start: number; end: number; iso: string | null; md: string; text: string }

const monthIndex = new Map<string, number>();
for (const [month, names] of MONTH_NAMES.entries()) {
  for (const name of names) monthIndex.set(name, month + 1);
}
const months = [...monthIndex.keys()].sort((a, b) => b.length - a.length).join("|");
const before = "(?<![\\p{L}\\p{M}\\d])";
const after = "(?![\\p{L}\\p{M}\\d])";
const month = `(${months})(?![\\p{L}\\p{M}])`;
const year = "(?:\\.?,?\\s*(\\d{4})(?!\\d))?";
const dayMonth = new RegExp(
  `${before}(\\d{1,2})(?:st|nd|rd|th|\\.|-?го|-?е)?\\s*(?:of\\s+)?${month}${year}`, "giu",
);
const monthDay = new RegExp(
  `${before}${month}\\.?\\s+(?:(?:की|माह की|மாதம்)\\s+)?(\\d{1,2})(?!\\d)` +
    `(?:st|nd|rd|th|-ஆம் தேதி| तारीख)?${year}`,
  "giu",
);
const iso = /(?<![\d./-])(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?![\d])/g;
const numeric = /(?<![\d./-])(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?![\d])/g;
const partial = /(?<![\d./-])(\d{1,2})\.(\d{1,2})\.(?!\d)/g;
const roman = /(?<!\d)(\d{1,2})\s+(XII|XI|IX|VIII|VII|VI|IV|V|III|II|I|X)\s+(\d{4})(?!\d)/g;
const romanMonths = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
const numberLabel = /(?:^|\s)(?:nr|no|номер|№)\.?\s*$/iu;
const leftoverMonth = new RegExp(`${before}(?:${months})${after}`, "giu");
const pad = (n: number) => String(n).padStart(2, "0");
const valid = (y: number, m: number, d: number) =>
  m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y || 2000, m, 0)).getUTCDate();

function modalMay(text: string, start: number, end: number): boolean {
  if (text.slice(start, end).toLowerCase() !== "may") return false;
  return /^\s+(?:i|we|you|apply|be|have|need|require|submit|ask|also|only|not)\b/i.test(text.slice(end))
    || (text[start] === "m" && !/\b(?:in|by|until|of|during)\s*$/i.test(text.slice(0, start))
      && !/^\s*\d/.test(text.slice(end)));
}

export function hasUnparsedMonth(text: string): boolean {
  return [...text.matchAll(leftoverMonth)].some((m) => !modalMay(text, m.index, m.index + m[0].length));
}

/** Returns offsets in input. The caller normalizes Unicode at the reply boundary, before finding offsets. */
export function findDates(input: string): DateHit[] {
  const text = normaliseDigits(input);
  const hits: DateHit[] = [];
  const add = (m: RegExpExecArray, y: number | null, mo: number, day: number) => {
    const start = m.index;
    if (!valid(y ?? 0, mo, day) || numberLabel.test(text.slice(0, start))) return;
    const md = `${pad(mo)}-${pad(day)}`;
    const end = start + m[0].length;
    hits.push({ start, end, iso: y ? `${y}-${md}` : null, md, text: input.slice(start, end) });
  };
  for (const m of text.matchAll(iso)) add(m, Number(m[1]), Number(m[2]), Number(m[3]));
  for (const m of text.matchAll(numeric)) {
    const y = Number(m[3]) + (m[3]!.length === 2 ? 2000 : 0);
    const a = Number(m[1]), b = Number(m[2]);
    if (valid(y, b, a)) add(m, y, b, a);
    else add(m, y, a, b);
  }
  for (const m of text.matchAll(partial)) add(m, null, Number(m[2]), Number(m[1]));
  for (const m of text.matchAll(roman)) add(m, Number(m[3]), romanMonths.indexOf(m[2]!) + 1, Number(m[1]));
  for (const m of text.matchAll(dayMonth)) {
    const name = m[2]!;
    const at = m.index + m[0].toLowerCase().indexOf(name.toLowerCase());
    if (modalMay(text, at, at + name.length) && !m[3]) continue;
    add(m, Number(m[3]) || null, monthIndex.get(name.toLowerCase())!, Number(m[1]));
  }
  for (const m of text.matchAll(monthDay)) add(m, Number(m[3]) || null, monthIndex.get(m[1]!.toLowerCase())!, +m[2]!);
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const result: DateHit[] = [];
  for (const h of hits) if (h.start >= (result.at(-1)?.end ?? 0)) result.push(h);
  return result;
}
