const UNIT: Array<[RegExp, "days" | "weeks" | "months"]> = [
  [/^(day|days|dzień|dni|dzien)$/i, "days"],
  [/^(week|weeks|tydzień|tygodnie|tygodni|tydzien|tygodnia)$/i, "weeks"],
  [/^(month|months|miesiąc|miesiące|miesięcy|miesiac|miesiace|miesiecy)$/i, "months"],
];
const englishOnes = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const polishOnes = ["jeden", "dwa", "trzy", "cztery", "pięć", "sześć", "siedem", "osiem", "dziewięć"];
const englishTens = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const polishTens = [
  "dwadzieścia", "trzydzieści", "czterdzieści", "pięćdziesiąt", "sześćdziesiąt",
  "siedemdziesiąt", "osiemdziesiąt", "dziewięćdziesiąt",
];
const words = new Map<string, number>([["a", 1], ["ten", 10], ["fourteen", 14], ["czternaście", 14]]);
for (const [ones, tens] of [[englishOnes, englishTens], [polishOnes, polishTens]]) {
  ones.forEach((word, i) => words.set(word, i + 1));
  tens.forEach((word, i) => words.set(word, (i + 2) * 10));
}

const compound = (tens: string[], separator: string, ones: string[]) =>
  `(?:${tens.join("|")})${separator}(?:${ones.join("|")})`;
// Match the whole compound before the single-word fallback. All groups here are noncapturing.
export const periodQuantity = [
  compound(englishTens, "[ -]", englishOnes), compound(polishTens, " ", polishOnes), String.raw`\d+|[\p{L}]+`,
].join("|");

const period = new RegExp(String.raw`(?<![\p{L}\d])(${periodQuantity})\s*[-(]?\s*([\p{L}]+)`, "iu");

/** "14 days", "2 weeks", "30 dni", "twenty-one days" -> a period; null when it cannot be read. */
export function parsePeriodText(text: string): { amount: number; unit: "days" | "weeks" | "months" } | null {
  const m = period.exec(text.trim().replace(/\s+/gu, " "));
  if (!m) return null;
  const [first, second] = m[1].toLowerCase().split(/[ -]/);
  const number = /^\d{1,4}$/.test(first) ? Number(first) : words.get(first);
  const unit = UNIT.find(([re]) => re.test(m[2]))?.[1];
  return number && unit ? { amount: number + (words.get(second) ?? 0), unit } : null;
}
