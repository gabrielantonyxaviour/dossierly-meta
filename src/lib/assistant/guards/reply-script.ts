import type { Locale } from "@/lib/i18n/locales";

const scripts = {
  en: /\p{Script=Latin}/u,
  hi: /\p{Script=Devanagari}/u,
  uk: /\p{Script=Cyrillic}/u,
  ta: /\p{Script=Tamil}/u,
};

/** Latin text keeps the app language. Russian and Ukrainian share the same supported reply language. */
export function replyLocale(text: string, appLocale: Locale): Locale {
  if (scripts.hi.test(text)) return "hi";
  if (scripts.ta.test(text)) return "ta";
  if (scripts.uk.test(text)) return "uk";
  return appLocale;
}

/** Count letters alone, so dates, combining marks and punctuation cannot distort the ratio. */
export function wrongReplyScript(text: string, locale: Locale): boolean {
  const prose = text.replace(/„[^”]*”/gu, "").replace(/\{\{[^{}]+\}\}|\[[A-Z]+_\d+\]/g, "");
  const letters = prose.match(/\p{L}/gu) ?? [];
  return letters.filter((letter) => scripts[locale].test(letter)).length * 2 < letters.length;
}
