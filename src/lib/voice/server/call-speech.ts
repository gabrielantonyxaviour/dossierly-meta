import { guardDates } from "../../assistant/guards/g1-dates";
import { g2Advice } from "../../assistant/guards/g2-advice";
import { g3Claims } from "../../assistant/guards/g3-claims";
import { g7Money } from "../../assistant/guards/g7-money";
import { g8Placeholders } from "../../assistant/guards/g8-placeholders";
import type { Guard, GuardCtx, GuardId } from "../../assistant/guards/types";
import { findDates } from "../../assistant/guards/date-detect";
import { Ledger } from "../../assistant/ledger";
import { resolverFor } from "../../assistant/fixed-lines";
import { isLocale } from "../../i18n/locales";
import type { CaseSnapshot } from "../../case/types";
import { warsawToday } from "../../case/warsaw";
import { screenClaim } from "./call-screen";

const guards: [GuardId, Guard][] = [["G8", g8Placeholders], ["G2", g2Advice], ["G3", g3Claims], ["G7", g7Money]];

// In spoken English "by the eighteenth" is a date without a month or year for the ledger to verify.
const ordinal = "(?:(?:twenty|thirty)[ -])?(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|" +
  "tenth|eleventh|twelfth|thirteenth|fourteenth|fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|" +
  "twentieth|thirtieth|\\d{1,2}(?:st|nd|rd|th))";
const partialDay = new RegExp(`\\b(?:by|until|on|before|after|due|deadline is) (?:the )?${ordinal}\\b`, "iu");

function trimmed(guard: GuardId) {
  // eslint-disable-next-line no-console -- Only a fixed stage and guard id go to Workers observability.
  console.info("assistant_voice_trim", { guard });
  return "";
}

/** Weekday-only guesses and conflicting weekdays must never contradict a saved date read aloud. */
function weekdayCheck(lang: string) {
  const format = new Intl.DateTimeFormat(lang, { weekday: "long", timeZone: "UTC" });
  const names = Array.from({ length: 7 }, (_, i) => format.format(Date.UTC(2024, 0, 1 + i)));
  const weekday = new RegExp(`(?<![\\p{L}\\p{M}])(?:${names.join("|")})(?![\\p{L}\\p{M}])`, "giu");
  return (text: string, ledger: Ledger) => {
    const days = [...text.matchAll(weekday)];
    if (!days.length) return true;
    const dates = findDates(text).flatMap(h => {
      const d = h.iso ? ledger.trusted(h.iso) : ledger.byMonthDay(h.md);
      return d ? [format.format(new Date(d.iso)).toLowerCase()] : [];
    });
    return days.length === dates.length && days.every((d, i) => dates[i] === d[0].toLowerCase());
  };
}

/** Created once per reply, held synchronously between the complete sentence boundary and both output lanes. */
export function speechGuard(snapshot: CaseSnapshot | null, lang: string) {
  const locale = isLocale(lang) ? lang : "en";
  const ledger = new Ledger(warsawToday());
  if (snapshot) {
    ledger.seedCaseDates(snapshot);
    for (const doc of snapshot.documents)
      for (const field of Object.values(doc.extractedFields)) ledger.addAmountsIn(field);
  }
  const ctx: GuardCtx = { ledger, locale, resolve: resolverFor(locale), blockCount: 0,
    protectedTerms: [], decisionOutcome: snapshot?.profile.decision?.outcome };
  const weekdayMatches = weekdayCheck(lang);
  return (raw: string, delivered = false) => {
    let sentence = raw.normalize("NFC");
    if (!delivered && screenClaim(sentence)) return trimmed("G4");
    for (const [id, guard] of guards) {
      const result = guard(sentence, ctx);
      if ("drop" in result) return trimmed(id);
      sentence = result.text;
    }
    if (!weekdayMatches(sentence, ledger) || (partialDay.test(sentence) && !findDates(sentence).length))
      return trimmed("G1");
    const date = guardDates(sentence, ledger, lang);
    return "drop" in date ? trimmed("G1") : date.text;
  };
}
