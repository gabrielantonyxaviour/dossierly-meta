import { VOICE_LANGS } from "../protocol";

// Keep decimal separators, signs, dates and currencies intact. Unknown number expressions stay
// literal so an uncertain reading of a number fails closed.
const lists: Record<string, string> = {
  en: "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen",
  pl: "zero jeden dwa trzy cztery pięć sześć siedem osiem dziewięć dziesięć jedenaście dwanaście",
  uk: "нуль один два три чотири п’ять шість сім вісім дев’ять десять",
  hi: "शून्य एक दो तीन चार पाँच छह सात आठ नौ दस",
  ta: "பூஜ்ஜியம் ஒன்று இரண்டு மூன்று நான்கு ஐந்து ஆறு ஏழு எட்டு ஒன்பது பத்து",
};
const numberWords = Object.fromEntries(Object.entries(lists).map(([lang, words]) => [
  lang, new Map(words.split(" ").map((word, i) => [word.replace(/[’']/gu, ""), String(i)])),
]));

function tokens(text: string): string[] {
  const clean = text.normalize("NFKC").toLowerCase().replace(/[’']/gu, "").replace(/−/gu, "-");
  // A sign before a currency symbol or separated by whitespace still changes the amount.
  const signed = clean.replace(/(?<=\p{L})-(?=\p{L})/gu, " ").replace(/([+-])\s*(?=\p{Nd})/gu, "$1");
  return signed.match(/[-+]?\p{Nd}+(?:[.,:/-]\p{Nd}+)*|[\p{L}\p{M}]+|\p{Sc}|[+%‰-]/gu) ?? [];
}

export function normaliseSpeech(text: string, lang = "en"): string {
  return tokens(text).map(word => numberWords[lang]?.get(word) ?? word).join(" ");
}

const calendars = new Map<string, Set<string>>();
const locales = new Set<string>([...VOICE_LANGS, "pl", "zh", "ja"]);
function calendarWords(lang: string): Set<string> {
  const locale = locales.has(lang) ? lang : "en";
  const known = calendars.get(locale);
  if (known) return known;
  const words = new Set<string>();
  // The day-number form includes genitive month names, e.g. "listopada".
  for (const style of ["short", "long"] as const) {
    for (const options of [{ month: style }, { month: style, day: "numeric" as const }, { weekday: style }]) {
      const formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
      for (let i = 0; i < 12; i++) {
        const date = options.weekday ? Date.UTC(2024, 0, i + 1) : Date.UTC(2024, i, 1);
        for (const part of formatter.formatToParts(date)) {
          if (part.type === "month" || part.type === "weekday") {
            // Some locales have multiword weekdays and punctuated abbreviations.
            for (const word of tokens(part.value)) words.add(word);
          }
        }
      }
    }
  }
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  for (const offset of [-2, -1, 0, 1, 2]) {
    const time = relative.format(offset, "day");
    if (!/\p{Nd}/u.test(time)) for (const word of tokens(time)) words.add(word);
  }
  calendars.set(locale, words);
  return words;
}

const currencies = new Set([
  "pln", "eur", "usd", "uah", "inr", "gbp", "cad", "aud", "chf", "cny", "jpy", "rub", "vnd",
  "zł", "pound", "pounds", "rupee", "rupees", "cent", "cents", "yen", "yuan", "euro", "euros", "євро",
  "фунт", "фунтів", "долар", "доларів", "долари", "доллар", "долларов", "йена", "рублей", "рупий",
]);
const currencyRoots = /^(?:złot|grosz|dollar|dolar|грив|рубл|रुप|रू|ரூபா|यूरो|டாலர்|யூரோ)/u;

// Numerical expressions outside the small equivalence table still need checking. Keep their words
// literal during comparison, including inflected stems used in Polish and Ukrainian amounts.
const quantityWords = /^(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|seventeen|eighteen|nineteen|half)$/u;
const scales = [
  /^(?:hundred|thousand|million|billion|quarter|dozen)/u,
  /^(?:dwa(?:dzie|naś)|trzy(?:dzie|naś)|czterdzie|pięćdzie|sześćdzie|siedemdz|osiemdz|dziewięćdz)/u,
  /^(?:sto$|st[ua]$|dwieście|trzysta|czterysta|tysi[ąę]|milion|miliard)/u,
  /^(?:двадц|тридц|сорок|п’ятдесят|пятдесят|шістдесят|сімдесят|вісімдесят|девяносто|сто$|сот|тисяч|мільйон)/u,
  /^(?:बीस|तीस|चालीस|पचास|साठ|सत्तर|अस्सी|नब्बे|सौ|हज़ार|हजार|लाख|करोड़)/u,
  /^(?:இருப|முப்ப|நாற்ப|ஐம்ப|அறுப|எழுப|எண்ப|தொண்ணூ|நூற|நூற்|ஆயிர|லட்ச|கோடி)/u,
];
const relativeDays = new Set([
  "today", "tomorrow", "yesterday", "tonight", "dziś", "dzisiaj", "jutro", "wczoraj", "pojutrze",
  "сьогодні", "завтра", "вчора", "післязавтра", "сегодня", "вчера", "послезавтра", "आज", "कल", "परसों",
  "இன்று", "நாளை", "நேற்று", "நாளைக்கு", "hôm", "mai",
]);
const unsegmentedDatesOrAmounts = /今日|明日|昨日|今天|明天|昨天|月[曜份]|元|円|[百千万億]|[一二三四五六七八九十]月/u;

export function requiresVerbatim(text: string, lang = "en"): boolean {
  if (/[\p{Nd}\p{Sc}%‰]/u.test(text) || unsegmentedDatesOrAmounts.test(text)) return true;
  const candidates = locales.has(lang) ? [lang] : [...locales];
  return tokens(text).some(word => candidates.some(locale => numberWords[locale]?.has(word)
    || calendarWords(locale).has(word))
    || relativeDays.has(word) || quantityWords.test(word) || scales.some(scale => scale.test(word))
    || currencies.has(word) || currencyRoots.test(word));
}
