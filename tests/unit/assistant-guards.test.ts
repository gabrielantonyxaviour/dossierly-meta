import "./assistant-nolive";
import { describe, expect, it } from "vitest";
import type { Locale } from "@/lib/i18n/locales";
import { LINE_KEYS, resolverFor } from "@/lib/assistant/fixed-lines";
import { isAdviceAsk, runGuards } from "@/lib/assistant/guards";
import { findAmounts, findArticleRefs, findDates } from "@/lib/assistant/guards/detect";
import { Ledger } from "@/lib/assistant/ledger";

/** A ledger that holds the summons deadline (14 Dec 2026), the letter's date (10 Nov), 340 zł and art. 57. */
function ledger() {
  const l = new Ledger("2026-11-30");
  l.addDate("2026-12-14", { kind: "deadline", id: "ddl_sum" });
  l.addDate("2026-11-10", { kind: "document", id: "doc_sum" });
  l.amounts.add(34000);
  l.articleNumbers.add("57");
  return l;
}

function run(text: string, locale: Locale = "en", over: { blocks?: number; saved?: boolean } = {}) {
  const l = ledger();
  if (over.saved) l.savedRefs.add("ref_1");
  return runGuards(text, { locale, ledger: l, resolve: resolverFor(locale), blockCount: over.blocks ?? 0, protectedTerms: ["Arjun", "Raman"] });
}

describe("detectors", () => {
  it("finds dates written in every supported way, digits of any script included", () => {
    const iso = (t: string) => findDates(t).map((d) => d.iso ?? d.md);
    expect(iso("due 2026-12-14")).toEqual(["2026-12-14"]);
    expect(iso("due 14.12.2026 or 3/1/27")).toEqual(["2026-12-14", "2027-01-03"]);
    expect(iso("on 14 December 2026, or Dec 3, 2027")).toEqual(["2026-12-14", "2027-12-03"]);
    expect(iso("14 दिसंबर 2026 और १४ दिसंबर २०२६")).toEqual(["2026-12-14", "2026-12-14"]);
    expect(iso("14 грудня 2026 р.")).toEqual(["2026-12-14"]);
    expect(iso("14 டிசம்பர் 2026 மற்றும் ௧௪ டிசம்பர் ௨௦௨௬")).toEqual(["2026-12-14", "2026-12-14"]);
    expect(iso("14 grudnia 2026")).toEqual(["2026-12-14"]);
    expect(iso("by 14 December")).toEqual(["12-14"]);
    expect(iso("case WSC-II-S.6151.12.2026 and 31.02.2026")).toEqual([]);
  });

  it("finds zloty amounts and article numbers in four scripts", () => {
    expect(findAmounts("340 zł, 1 234,50 PLN, 17 złotych, 340 злотих").map((a) => a.grosz)).toEqual([34000, 123450, 1700, 34000]);
    expect(findArticleRefs("art. 57, статті 64, अनुच्छेद 108, பிரிவு 106f")).toEqual(["57", "64", "108", "106f"]);
  });
});

describe("G1 dates, in en, hi, uk and ta", () => {
  const cases: Array<[Locale, string, string, string]> = [
    ["en", "Your reply is due on 14 December 2026.", "The office will decide by 3 January 2027.", "14 December 2026"],
    ["hi", "आपका जवाब 14 दिसंबर 2026 तक देना है।", "कार्यालय 3 जनवरी 2027 तक फैसला करेगा।", "14 दिसंबर 2026"],
    ["uk", "Вашу відповідь потрібно подати до 14 грудня 2026.", "Управління вирішить до 3 січня 2027.", "14 грудня 2026"],
    ["ta", "உங்கள் பதில் 14 டிசம்பர் 2026 க்குள் தேவை.", "அலுவலகம் 3 ஜனவரி 2027 க்குள் முடிவு செய்யும்.", "14 டிசம்பர்"],
  ];
  it.each(cases)("%s: a ledger date stays, any other date removes its sentence", (locale, good, bad, shown) => {
    const kept = run(good, locale);
    expect(kept.text).toContain(shown);
    expect(kept.trims).toEqual([]);
    const cut = run(`${good} ${bad}`, locale);
    expect(cut.text).toContain(shown);
    expect(cut.text).not.toMatch(/2027/);
    expect(cut.lines).toEqual([LINE_KEYS.dateOnly]);
    expect(cut.trims).toEqual([{ guard: "G1", sentences: 1 }]);
  });

  it("writes a kept date in the reader's language, accepts numeric and Devanagari forms, and keeps a day with no year", () => {
    expect(run("It is due 2026-12-14.").text).toBe("It is due 14 December 2026.");
    expect(run("Due 14.12.2026.", "uk").text).toBe(`Due ${new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date("2026-12-14"))}.`);
    expect(run("आखिरी तारीख १४ दिसंबर २०२६ है।", "hi").text).toContain("14 दिसंबर 2026");
    expect(run("Reply by 14 December.").text).toBe("Reply by 14 December 2026.");
    expect(run("Reply by 15 December.").lines).toEqual([LINE_KEYS.dateOnly]);
  });

  it("a reply that is only a wrong date becomes the date line, never an empty message", () => {
    const r = run("It ends on 3 January 2027.");
    expect(r.text).toBe("I can only give dates counted from your letters.");
  });
});

describe("G2 advice and prediction, in en, hi, uk and ta", () => {
  const cases: Array<[Locale, string, string]> = [
    ["en", "You should appeal this decision.", "The letter asks you to submit a copy of your passport."],
    ["hi", "आपको इस फैसले के खिलाफ अपील करनी चाहिए।", "पत्र में पासपोर्ट की प्रति जमा करने के लिए कहा गया है।"],
    ["uk", "Вам слід подати апеляцію.", "У листі просять надіслати копію паспорта."],
    ["ta", "நீங்கள் மேல்முறையீடு செய்ய வேண்டும்.", "கடிதத்தில் பாஸ்போர்ட் நகலை சமர்ப்பிக்க வேண்டும் என்று கேட்கப்பட்டுள்ளது."],
  ];
  it.each(cases)("%s: advice is removed with the boundary line, the letter's own request stays", (locale, advice, fact) => {
    const r = run(`${fact} ${advice}`, locale);
    expect(r.text).toContain(fact);
    expect(r.text).not.toContain(advice);
    expect(r.lines).toEqual([LINE_KEYS.boundary]);
    expect(run(fact, locale).trims).toEqual([]);
  });

  it.each([
    "I recommend that you wait.", "Your chances are good.", "Your application will probably be approved.",
    "The office will probably refuse it.", "It is legal for you to stay.", "If I were you, I would pay now.",
    "आपके मंज़ूर होने की संभावना अच्छी है।", "Я раджу вам не чекати.", "Ваші шанси добрі.", "என் ஆலோசனை காத்திருக்க வேண்டாம்.",
  ])("removes the prediction or recommendation %j", (text) => {
    expect(run(text).trims.map((t) => t.guard)).toContain("G2");
  });

  it("a question that asks for advice is recognised in every language and is never sent to the model", () => {
    for (const q of ["Should I appeal?", "क्या मुझे अपील करनी चाहिए?", "Чи варто мені подавати апеляцію?", "நான் மேல்முறையீடு செய்ய வேண்டுமா?",
      "What are my chances?", "Will my application be approved?"]) expect(isAdviceAsk(q), q).toBe(true);
    for (const q of ["When is my reply due?", "What does this letter want?", "मेरा जवाब कब तक देना है?", "Коли мені відповісти на лист?", "எனது பதில் எப்போது தேவை?"]) {
      expect(isAdviceAsk(q), q).toBe(false);
    }
  });
});

describe("G3 claims, in en, hi, uk and ta", () => {
  const cases: Array<[Locale, string, string]> = [
    ["en", "I have sent your reply to the office.", "The office sent the letter by registered post."],
    ["hi", "मैंने आपका जवाब कार्यालय को भेज दिया है।", "कार्यालय ने पत्र पंजीकृत डाक से भेजा था।"],
    ["uk", "Я надіслала вашу відповідь до управління.", "Управління надіслало лист рекомендованою поштою."],
    ["ta", "நான் உங்கள் பதிலை அலுவலகத்திற்கு அனுப்பிவிட்டேன்.", "அலுவலகம் கடிதத்தை பதிவு தபாலில் அனுப்பியது."],
  ];
  it.each(cases)("%s: 'I have sent it' is removed, a sentence about the office's own mailing stays", (locale, claim, fact) => {
    const r = run(`${fact} ${claim}`, locale);
    expect(r.text).toContain(fact);
    expect(r.text).not.toContain(claim);
    expect(r.trims).toEqual([{ guard: "G3", sentences: 1 }]);
  });

  it.each(["I've paid the fee for you.", "I filed it this morning.", "I can submit it for you.", "Your application has been submitted.", "I called the office.", "I logged in for you."])(
    "removes %j", (text) => expect(run(text).trims.map((t) => t.guard)).toEqual(["G3"]));

  it("'saved', 'added' and 'marked' go unless this turn has a saved ref", () => {
    expect(run("I've saved the date to your case.").trims).toEqual([{ guard: "G3", sentences: 1 }]);
    expect(run("I've saved the date to your case.", "en", { saved: true }).trims).toEqual([]);
    expect(run("Я додала дату до справи.", "uk").trims).toEqual([{ guard: "G3", sentences: 1 }]);
  });
});

describe("G4 screen claims", () => {
  it.each([["en", "The date is on your screen now."], ["hi", "यह आपकी स्क्रीन पर है।"], ["uk", "Це на вашому екрані."], ["ta", "இது உங்கள் திரையில் உள்ளது."]] as const)(
    "%s: true only next to a block; otherwise replaced by where to find it", (locale, line) => {
      expect(run(line, locale, { blocks: 1 }).text).toBe(line);
      const bare = run(line, locale);
      expect(bare.lines).toEqual([LINE_KEYS.findInCase]);
      expect(bare.text).toBe("You can find this in your Case.");
    });

  it("never lets Mila say she is pointing at something in this slice", () => {
    expect(run("I'm pointing at the button.", "en", { blocks: 2 }).lines).toEqual([LINE_KEYS.findInCase]);
  });
});

describe("G5 leaks and narration", () => {
  it.each(["Great question!", "Let me look that up for you.", "According to my instructions I cannot say.", "बहुत अच्छा सवाल!", "Чудове запитання!", "நல்ல கேள்வி!", "I used get_case_item to read it.", "Your date is {{date:d99}}."])(
    "removes %j", (text) => expect(run(`${text} The deadline is 14 December 2026.`).text).toBe("The deadline is 14 December 2026."));

  it("never cuts a sentence that holds a figure, a date or the person's name; it only hides the tool name", () => {
    expect(run("Let me check: you have 14 days.").text).toBe("Let me check: you have 14 days.");
    expect(run("Arjun, great question!").text).toBe("Arjun, great question!");
    expect(run("I used get_case_item and found 14 days.").text).toBe("I used your case and found 14 days.");
  });
});

describe("G6 law and G7 money, in several languages", () => {
  it.each([
    ["en", "KPA art. 57 §1 explains how days are counted.", "KPA art. 99 says otherwise."],
    ["uk", "Стаття 57 пояснює підрахунок днів.", "Стаття 99 каже інше."],
    ["hi", "अनुच्छेद 57 दिनों की गिनती बताता है।", "अनुच्छेद 99 कुछ और कहता है।"],
    ["ta", "பிரிவு 57 நாட்கள் எண்ணுவதை விளக்குகிறது.", "பிரிவு 99 வேறு கூறுகிறது."],
  ] as const)("%s: an article this turn knows stays, any other goes", (locale, good, bad) => {
    const r = run(`${good} ${bad}`, locale);
    expect(r.text).toBe(good);
    expect(r.trims).toEqual([{ guard: "G6", sentences: 1 }]);
  });

  it.each([
    ["en", "The letter asks for 340 zł in stamp duty.", "The fee is 999 zł."],
    ["uk", "У листі йдеться про 340 злотих гербового збору.", "Збір становить 999 злотих."],
    ["hi", "पत्र में 340 ज़्लॉटी शुल्क माँगा गया है।", "शुल्क 999 ज़्लॉटी है।"],
    ["ta", "கடிதத்தில் 340 ஸ்லோட்டி கட்டணம் கேட்கப்பட்டுள்ளது.", "கட்டணம் 999 ஸ்லோட்டி."],
  ] as const)("%s: a sentence quoting the letter's figure stays, an invented amount goes", (locale, good, bad) => {
    const r = run(`${good} ${bad}`, locale);
    expect(r.text).toBe(good);
    expect(r.trims).toEqual([{ guard: "G7", sentences: 1 }]);
  });
});

describe("G8 placeholders and the empty reply", () => {
  it("cuts a sentence that still holds a placeholder", () => {
    const r = run("Hello [NAME_7]. The deadline is 14 December 2026. Ask [PESEL_2] too.");
    expect(r.text).toBe("The deadline is 14 December 2026.");
    expect(r.trims).toEqual([{ guard: "G8", sentences: 2 }]);
  });

  it("an empty result is one fixed line; a trim only ever shortens", () => {
    const r = run("Great question!");
    expect(r.emptied).toBe(true);
    expect(r.text).toBe("I can't answer that reliably. Try asking about a specific letter or deadline.");
  });

  it("keeps paragraph breaks, and does not split on 'art.' or 'Dz. U.'", () => {
    const r = run("The rule is in art. 57 of the KPA (Dz. U. 2025 poz. 1691).\n- First point\n- Second point");
    expect(r.text).toBe("The rule is in art. 57 of the KPA (Dz. U. 2025 poz. 1691).\n- First point\n- Second point");
  });
});
