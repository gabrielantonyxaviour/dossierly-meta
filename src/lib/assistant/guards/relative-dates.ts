import type { Locale } from "@/lib/i18n/locales";
import type { Ledger } from "../ledger";
import { normaliseDigits } from "./digits";

/** Relative time is checked against the server's rendering for each saved day. Durations in a rule are distinct. */
const number = "(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|fourteen)";
const en = [
  "today|tomorrow|yesterday|(?:day after tomorrow|day before yesterday)",
  "next (?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)",
  `in ${number} (?:days?|weeks?|months?)`, `${number} days? (?:left|remaining|ago)`,
];
const hi = [
  "आज|कल|परसों|अगले (?:हफ़्ते|हफ्ते|सप्ताह|महीने)",
  "\\d+ (?:दिन|दिनों|हफ़्तों|सप्ताह) (?:बाकी|बचे|में|पहले|बाद)",
];
const uk = [
  "сьогодні|завтра|післязавтра|вчора|учора|позавчора|наступного (?:тижня|місяця)",
  "через \\d+ (?:дн[іяіе]в?|день|тижн[іія][вя]?)", "залишилося \\d+(?: д(?:ні|нів|ень))?",
  "\\d+ (?:дні|днів|день) тому",
];
const ta = [
  "நாளை மறுநாள்|நேற்று முன்தினம்|இன்று|நாளை|நேற்று|அடுத்த (?:வாரம்|மாதம்)",
  "\\d+ (?:நாட்கள்|நாள்|நாட்களுக்கு) (?:உள்ளன|மீதம்|முன்)", "\\d+ (?:நாட்களில்|நாளில்)",
];
const plru = [
  "dzisiaj|dziś|jutro|pojutrze|w przyszłym tygodniu|za \\d+ (?:dni|tygodni)",
  "сегодня|завтра|послезавтра|на следующей неделе|через \\d+ (?:день|дня|дней|недели|недель)",
];
const words = [...en, ...hi, ...uk, ...ta, ...plru].join("|");
const phrase = new RegExp(`(?<![\\p{L}\\p{M}])(?:${words})(?![\\p{L}\\p{M}])`, "giu");

export function uncheckedRelative(
  sentence: string, ledger: Ledger, locale: Locale, relative: (n: number, locale: Locale) => string,
): boolean {
  const text = normaliseDigits(sentence);
  for (const m of text.matchAll(/\byou have (\d+) days? to\b/gi)) {
    if (!ledger.dates.some((d) => ledger.daysLeft(d.iso) === Number(m[1]))) return true;
  }
  const hits = [...text.matchAll(phrase)];
  if (!hits.length) return false;
  const allowed = new Set(ledger.dates.map((d) => normaliseDigits(relative(ledger.daysLeft(d.iso), locale))));
  return hits.some((m) => !allowed.has(m[0].toLowerCase()));
}
