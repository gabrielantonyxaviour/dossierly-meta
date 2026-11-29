import { parsePeriodText, periodQuantity } from "./period-text";
import type { TaxDeadlineEvidence } from "./tax/evidence";

type ReadRule = {
  amount?: number | null;
  days?: number | null;
  unit?: NonNullable<TaxDeadlineEvidence["period"]>["unit"] | null;
  from?: TaxDeadlineEvidence["from"];
  quote?: string;
  fixedDate?: string | null;
  statedDate?: string | null;
};

/** Both scan and email readers retain exactly the period, start and fixed date supplied by the letter. */
export function deadlineEvidenceFrom(rule?: ReadRule | null, delivery: TaxDeadlineEvidence["delivery"] = null)
  : TaxDeadlineEvidence {
  const amount = rule?.amount ?? rule?.days;
  const unit = rule?.unit ?? (rule?.days ? "days" : null);
  return {
    period: amount && unit ? { amount, unit } : null, from: rule?.from ?? null, quote: rule?.quote ?? "",
    fixedDate: rule?.fixedDate ?? rule?.statedDate ?? null, delivery,
  };
}

// Keep the term and its start in a single clause. A bare duration, minimum or choice of periods
// does not establish a deadline. Normalize only for matching; store the original wording as evidence.
const quantity = String.raw`(?<![\p{L}\d])(${periodQuantity}) ([\p{L}]+)`;
const polishStart = String.raw`(?:licząc )?od (?:dnia |daty )?(?:doręczenia|otrzymania|odbioru)`;
const englishStart = String.raw`(?:from|of|after) (?:the (?:date|day) of )?(?:receipt|receiving|delivery)`;
const deliveryPeriod = new RegExp(`${quantity},? (?:${polishStart}|${englishStart})(?![\\p{L}])`, "giu");
const qualified = /\b(?:not|never|nie|minimum|at least|no less than|more than|co najmniej|przynajmniej)\b/i;
// A number in words must start at a phrase boundary, never in the middle of a longer quantity.
const startsNumberWord = /(?:^|[.:;!?] *|\b(?:within|in|has|have|period of|w terminie|w ciągu|termin wynosi) )$/i;
const alternativeBefore = /(?:\b(?:or|lub|albo)|\d\s*(?:[-–—]|to|do))\s*$/i;
const alternativeAfter = /\b(?:or|lub|albo)\s+(?:within\b|w (?:terminie|ciągu)\b|\d)/i;

export function storedLetterRule(fields: Record<string, string>, title: string) {
  const quotes = [fields.deadlineQuote, fields.text, fields.body, fields.letterText, fields.summary, fields.deadline,
    fields.requested, fields.asks, fields.subject, fields.fromEmail, title].filter(Boolean);
  let recovered: TaxDeadlineEvidence | undefined;
  for (const quote of quotes) {
    const text = quote.replace(/\s+/gu, " ");
    for (const match of text.matchAll(deliveryPeriod)) {
      // A phrase such as "the date of delivery" contains no period.
      if (!parsePeriodText(`1 ${match[2]}`)) continue;
      const parsed = parsePeriodText(`${match[1]} ${match[2]}`);
      const prefix = text.slice(0, match.index);
      if (/\d(?:[.,/]| )$/.test(prefix)) return undefined;
      if (!/^\d+$/.test(match[1]) && !startsNumberWord.test(prefix.trimStart())) return undefined;
      const before = prefix.split(/[.!?;]/).at(-1) ?? "";
      const after = text.slice(match.index + match[0].length).split(/[.!?;]/)[0];
      const qualifier = before.replace(/\b(?:not later than|nie później niż) /gi, "");
      if (!parsed || parsed.amount > 1000 || qualified.test(qualifier) ||
        alternativeBefore.test(before) || alternativeAfter.test(after)) return undefined;
      if (recovered?.period && (recovered.period.amount !== parsed.amount || recovered.period.unit !== parsed.unit)) {
        return undefined;
      }
      recovered ??= deadlineEvidenceFrom({ ...parsed, from: "delivery", quote });
    }
  }
  return recovered;
}
