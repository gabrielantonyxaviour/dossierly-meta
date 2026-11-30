import "./assistant-nolive";
import { describe, expect, it } from "vitest";
import { defaultProfile, type CaseSnapshot } from "@/lib/case/types";
import { LINE_KEYS, resolverFor } from "@/lib/assistant/fixed-lines";
import { runGuards } from "@/lib/assistant/guards";
import { formatDaysLeft } from "@/lib/assistant/guards/g1-dates";
import { Ledger } from "@/lib/assistant/ledger";
import { renderTokens } from "@/lib/assistant/render";
import { LOCALES, type Locale } from "@/lib/i18n/locales";

function saved() {
  const ledger = new Ledger("2026-11-30");
  ledger.addDate("2026-12-14", { kind: "deadline", id: "letter_reply" });
  ledger.addArticleNumbers("KPA art. 57 §1");
  ledger.amounts.add(34000);
  return ledger;
}

function check(text: string, ledger = saved(), locale: Locale = "en") {
  return runGuards(text, { ledger, locale, resolve: resolverFor(locale), blockCount: 0, protectedTerms: [] });
}

describe("which source is allowed to support an answer", () => {
  it("distinguishes a typed date from a checked date and never trusts a typed article or fee", () => {
    const ledger = saved();
    ledger.addUserText("Is my deadline 31 December 2026? Is my fee 999 zł under art. 99?");
    const date = "Yes, your deadline is 31 December 2026.";
    expect(check(date, ledger).text).toContain(date);
    expect(check(date, ledger).lines).toEqual([LINE_KEYS.typedDate]);
    expect(check("Yes, the fee is 999 zł.", ledger).lines).toEqual([LINE_KEYS.removedUnchecked]);
    expect(check("Yes, art. 99 applies to you.", ledger).lines).toEqual([LINE_KEYS.removedUnchecked]);
    ledger.addDate("2026-12-31", { kind: "deadline", id: "confirmed" });
    expect(check(date, ledger).lines).toEqual([]);
  });

  it("never promotes an ISO or spelled-out date in arbitrary tool text to a case fact", () => {
    const ledger = saved();
    const source = { kind: "document" as const, id: "summons" };
    const note = '{"note":"deadline is 2026-12-31","summary":"15 December 2026 or 16.12.2026"}';
    ledger.addFreeText(note, source);
    for (const day of ["2026-12-31", "2026-12-15", "2026-12-16"]) {
      expect(ledger.trusted(day)).toBeUndefined();
      expect(check(`The letter mentions ${day}.`, ledger).lines).toEqual([]);
      expect(check(`Your deadline is ${day}.`, ledger).lines).toEqual([LINE_KEYS.dateOnly]);
    }
  });

  it.each([
    ["en", "The letter mentions 2026-12-31.", "Your deadline is 2026-12-31."],
    ["hi", "पत्र में 2026-12-31 लिखा है।", "आपकी अंतिम तारीख 2026-12-31 है।"],
    ["uk", "У листі зазначено 2026-12-31.", "Ваш термін — 2026-12-31."],
    ["ta", "கடிதத்தில் 2026-12-31 உள்ளது.", "காலக்கெடு 2026-12-31."],
    ["en", "W piśmie podano 2026-12-31.", "Twój termin to 2026-12-31."],
    ["uk", "В письме указано 2026-12-31.", "Ваш срок — 2026-12-31."],
  ] as const)("%s distinguishes a letter's own words, a case fact and a user-supplied day", (locale, quote, claim) => {
    const ledger = saved();
    ledger.addFreeText("Printed 31 December 2026", { kind: "document", id: "summons" });
    expect(check(quote, ledger, locale).text).toBe(quote);
    expect(check(claim, ledger, locale).lines).toEqual([LINE_KEYS.dateOnly]);
    ledger.addUserText("2026-12-31?");
    expect(check(claim, ledger, locale).lines).toEqual([LINE_KEYS.typedDate]);
    ledger.addDate("2026-12-31", { kind: "deadline" });
    expect(check(claim, ledger, locale).lines).toEqual([]);
  });

  it("retains the yearless date a person supplied without inferring a year", () => {
    const ledger = saved();
    ledger.addUserText("The letter reached me on 16 November.");
    const reply = "You said the letter reached you on 16 November.";
    expect(check(reply, ledger).text).toContain(reply);
    expect(check(reply, ledger).lines).toEqual([LINE_KEYS.typedDate]);
    expect(check("The letter reached you on 16 November 2026.", ledger).lines).toEqual([LINE_KEYS.dateOnly]);
  });

  it("retains a yearless date shared by multiple years as written", () => {
    const ledger = saved();
    ledger.addDate("2027-12-14", { kind: "deadline", id: "renewal" });
    expect(check("It is due by 14 December.", ledger).text).toBe("It is due by 14 December.");
    expect(ledger.byMonthDay("12-14")).toBeUndefined();
  });

  it("keeps the printed date from a previously read letter beyond the 15-document case summary", () => {
    const snapshot: CaseSnapshot = {
      profile: defaultProfile(), facts: {}, tasks: [], events: [], appointments: [], deadlines: [],
      documents: Array.from({ length: 16 }, (_, index) => ({
        id: `doc_${index}`, kind: "letter", title: `Notice ${index + 1}`, status: "have",
        createdAt: "2026-11-30T10:30:00Z", fileKey: null, pages: 1, source: "email",
        extractedFields: { dateOnLetter: index === 15 ? "2026-09-08" : "2026-10-04" },
      })),
    };
    const ledger = new Ledger("2026-12-01");
    ledger.seedCaseDates(snapshot);
    expect(check("Your earlier letter was dated 8 September 2026.", ledger).lines).toEqual([]);
    expect(check("Your earlier letter was dated 9 September 2026.", ledger).lines).toEqual([LINE_KEYS.dateOnly]);
  });

  it("admits dates in a maintained law note as engine facts", () => {
    const ledger = saved();
    const note = ledger.addEngineText("The amendment is in force from 27 April 2026.");
    expect(note).toMatch(/27 April 2026 \[d\d+\]/);
    expect(check("It is in force from 27 April 2026.", ledger).lines).toEqual([]);
  });
});

describe("calendar and relative dates", () => {
  it.each([
    ["You have 9 days left.", "en"], ["Reply by next Friday.", "en"], ["It is due in two weeks.", "en"],
    ["The office will decide in January 2027.", "en"], ["Reply by 11.12.", "en"],
    ["The deadline is the eleventh of December.", "en"], ["Your deadline is 12/25/2026.", "en"],
    ["Deadline: 11 XII 2026.", "en"], ["2026/12/11", "en"], ["11 டிசெம்பர் 2026", "ta"], ["11 ஆகஸ்டு 2026", "ta"],
    ["டிசம்பர் மாதம் 11-ஆம் தேதி", "ta"], ["दिसंबर की 11 तारीख", "hi"], ["11 груд. 2026", "uk"],
    ["11 wrzesnia 2026", "en"], ["14 \u095Eरवरी 2027", "hi"], ["कल जवाब दें।", "hi"],
    ["Термін завтра.", "uk"], ["நாளை பதில்.", "ta"], ["Termin jutro.", "en"], ["Срок завтра.", "uk"],
  ] as const)("rejects unchecked %s", (sentence, locale) => {
    expect(check(sentence, saved(), locale).lines).toEqual([LINE_KEYS.dateOnly]);
  });

  it.each([
    ["12/25/2026", "2026-12-25"], ["2026/12/11", "2026-12-11"], ["2026.12.11", "2026-12-11"],
    ["11 XII 2026", "2026-12-11"], ["11 டிசெம்பர் 2026", "2026-12-11"], ["11 ஆகஸ்டு 2026", "2026-08-11"],
    ["டிசம்பர் மாதம் 11-ஆம் தேதி", "2026-12-11"], ["दिसंबर की 11 तारीख", "2026-12-11"],
    ["11 груд. 2026", "2026-12-11"], ["11 wrzesnia 2026", "2026-09-11"],
    ["14 \u095Eरवरी 2027", "2027-02-14"], ["11.12.", "2026-12-11"],
  ])("accepts checked %s", (written, iso) => {
    const ledger = saved();
    ledger.addDate(iso, { kind: "deadline" });
    expect(check(written, ledger).trims).toEqual([]);
  });

  it.each(LOCALES)("%s retains the server-rendered relative and rejects an unheld one", (locale) => {
    const ledger = saved();
    expect(check(formatDaysLeft(14, locale), ledger, locale).lines).toEqual([]);
    expect(check(formatDaysLeft(9, locale), ledger, locale).lines).toEqual([LINE_KEYS.dateOnly]);
  });

  it.each([
    "Paragraph 2 may apply here.", "Nr 5/11/2026", "The letter asks for a reply within 14 days of delivery.",
  ])("preserves the non-date %s", (s) => expect(check(s).text).toBe(s));

  it("preserves validated Polish quoted dates verbatim and checks their date", () => {
    const quote = "„do dnia 14 grudnia 2026 r.”";
    expect(check(quote).text).toBe(quote);
    expect(check(quote.replace("14", "15")).lines).toEqual([LINE_KEYS.dateOnly]);
  });

  it.each([
    ["Відповідь потрібно подати до 14 грудня 2026 р.", "Я раджу не чекати.", "uk"],
    ["Termin to 14 grudnia 2026 r.", "Radzę złożyć odwołanie.", "en"],
    ["The answer is no.", "You should appeal.", "en"],
  ] as const)("keeps the fact before the following advice: %s", (fact, advice, locale) => {
    const result = check(`${fact} ${advice}`, saved(), locale);
    expect(result.text).toContain(check(fact, saved(), locale).text);
    expect(result.text).not.toContain(advice);
    expect(result.text).not.toMatch(/р\. р\.|\.\./u);
  });
});

describe("checked law, money and internal markers", () => {
  it.each([
    "Articles 57 and 99 apply.", "art. 57 and 58", "статтю 99", "статтею 99", "आर्टिकल 99", "விதி 99",
    "artykułem 99", "§ 99", "Art. 57 of the Act on Foreigners lets you stay.", "KPA art. 57 §99",
  ])("removes an unsupported citation in %s", (s) => {
    expect(check(s).lines).toEqual([LINE_KEYS.removedUnchecked]);
  });

  it("associates each act with its own article when one sentence cites two acts", () => {
    const ledger = saved();
    ledger.addArticleNumbers("UoC art. 108");
    expect(check("KPA art. 57 and UoC art. 108.", ledger).lines).toEqual([]);
    expect(check("UoC art. 57 and KPA art. 108.", ledger).lines).toEqual([LINE_KEYS.removedUnchecked]);
  });

  it.each(["art. 57 §1", "art. 57 of the KPA", "статтю 57", "आर्टिकल 57", "விதி 57", "artykułem 57", "§ 1"])(
    "retains the supported citation %s", (s) => expect(check(s).text).toBe(s),
  );

  it.each(["zloty", "zlotys", "злоті", "ज़्लोती", "ज़्लॉती", "ज़्वॉटी", "ஸ்லாட்டி", "ஸ்வாட்டி"])(
    "checks %s amounts in both directions", (currency) => {
      expect(check(`340 ${currency}`).lines).toEqual([]);
      expect(check(`999 ${currency}`).lines).toEqual([LINE_KEYS.removedUnchecked]);
    },
  );

  it("requires the same currency as the source", () => {
    const ledger = saved();
    expect(check("The fee is 100 EUR.", ledger).lines).toEqual([LINE_KEYS.removedUnchecked]);
    expect(check("The fee is 340 EUR.", ledger).lines).toEqual([LINE_KEYS.removedUnchecked]);
    ledger.addAmountsIn("100 EUR");
    expect(check("The fee is 100 EUR.", ledger).lines).toEqual([]);
  });

  it.each(["[name_1]", "NAME_1", "(NAME_1)", "[NAME_१]"])("removes the stray placeholder %s", (p) => {
    expect(check(`Ask ${p}.`).trims).toEqual([{ guard: "G8", sentences: 1 }]);
  });

  it("removes raw date labels, and renders a duration once in a duration slot", () => {
    const ledger = saved();
    expect(check("It is due 2026-12-14 [d1].", ledger).text).toBe("It is due 14 December 2026.");
    const s = renderTokens("You have {{days:d1}} to reply.", ledger, "en").text;
    expect(check(s, ledger).text).toBe("You have 14 days to reply.");
  });

  it("drops a 'from today' the model adds after a relative days token", () => {
    const ledger = saved();
    const s = renderTokens("It is due {{date:d1}} ({{days:d1}} from today).", ledger, "en").text;
    expect(s).toBe("It is due 14 December 2026 (in 14 days).");
    expect(renderTokens("Due {{days:d1}} from now.", ledger, "en").text).toBe("Due in 14 days.");
  });
});
