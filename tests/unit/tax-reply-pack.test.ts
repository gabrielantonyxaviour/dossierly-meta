import "./tax-test-guard";
import { describe, expect, it } from "vitest";
import { buildCoverLetter, enclosureTitlePl, SEND_STEPS, type CoverInput } from "@/lib/legal/tax/reply";
import { buildAdviserPack, type AdviserPackInput } from "@/lib/legal/tax/adviser-pack";

const cover: CoverInput = {
  office: "Naczelnik Urzędu Skarbowego Warszawa-Ursynów", caseReference: "1449-SPR.4011.123.2026",
  letterDate: "2026-11-10", letterTypePl: "WEZWANIE", years: [2025, 2020, 2025],
  names: ["Anika Raman", "Vikram Raman"], address: "ul. Dereniowa 8, Warszawa", city: "Warszawa",
  today: "2026-11-17", channel: "post", replyToRequest: true,
  enclosures: [{ title: "Sworn translation of marriage certificate",
    titlePl: "Tłumaczenie przysięgłe aktu małżeństwa", pages: 2 }],
};

describe("procedural tax cover letter", () => {
  it("returns Polish text and an English gloss, using only the supplied enclosures", () => {
    const r = buildCoverLetter(cover);
    expect(r.pl).toContain("przekazujemy");
    expect(r.pl).toContain("17.11.2026");
    expect(r.pl).toContain("znak sprawy: 1449-SPR.4011.123.2026");
    expect(r.pl).toContain("lata podatkowe 2020, 2025");
    expect(r.pl).toContain("1. Tłumaczenie przysięgłe aktu małżeństwa (2 s.)");
    expect(r.en).toContain("Sworn translation of marriage certificate (2 pages)");
    expect(r.en).toContain("we are sending");
    expect(r.pl).toContain("…………………………………\nAnika Raman");
    expect(r.pl).not.toMatch(/korekt|wspólnoś|uznaj|wnosimy|paszport/i);
    expect(r.subject).toContain(cover.caseReference);
    expect(buildCoverLetter(cover)).toEqual(r);
  });
  it("handles a single sender, missing facts and the electronic signature presentation", () => {
    const r = buildCoverLetter({ ...cover, names: [], address: "", city: "", office: null,
      caseReference: null, letterDate: null, enclosures: [], channel: "e_urzad", replyToRequest: false });
    expect(r.pl).toContain("Przekazuję");
    expect(r.pl).toContain("[znak sprawy]");
    expect(r.pl).toContain("[wykaz załączników]");
    expect(r.pl).not.toContain("…………………………………");
    expect(r.en).toContain("COVER LETTER");
  });
  it("keeps an IAS addressee exactly as given", () => {
    const r = buildCoverLetter({ ...cover, office: "Dyrektor Izby Administracji Skarbowej w Warszawie" });
    expect(r.pl).not.toContain("Naczelnik Dyrektor");
    expect(r.pl).toContain("Dyrektor Izby Administracji Skarbowej w Warszawie");
    expect(enclosureTitlePl("pit_returns", "Returns")).toBe("Kopie zeznań PIT i UPO");
    expect(enclosureTitlePl("other", "Custom enclosure")).toBe("Custom enclosure");
  });
  it("provides post, e-US and in-person proof-of-filing steps", () => {
    expect(SEND_STEPS.post.steps.join(" ")).toContain("Poczta Polska");
    expect(SEND_STEPS.post.proof).toContain("posting date");
    expect(SEND_STEPS.e_urzad.steps.join(" ")).toContain("Pismo ogólne");
    expect(SEND_STEPS.e_urzad.proof).toContain("UPP");
    expect(SEND_STEPS.in_person.proof).toContain("stamped copy");
  });
  it("rejects invalid dates, page counts and too many names at the boundary", () => {
    expect(() => buildCoverLetter({ ...cover, today: "2026-02-30" })).toThrow();
    expect(() => buildCoverLetter({ ...cover, enclosures: [{ title: "Translation", pages: -1 }] })).toThrow();
    expect(() => buildCoverLetter({ ...cover, names: ["Anika", "Vikram", "Ravi"] })).toThrow();
  });
});

const pack: AdviserPackInput = {
  generatedAt: "2026-11-17T12:00:00Z", today: "2026-11-17",
  case: { id: "tax_case_1", title: "Joint PIT 2020–2025", office: cover.office,
    caseReference: cover.caseReference, people: [{ id: "spouse1", label: "Anika" }],
    documents: [{ id: "translation", title: "Sworn translation", docType: "sworn_translation",
      status: "requested", ownerId: "spouse1", dueDate: "2026-11-30", note: "Translator contacted" }],
    openQuestions: ["Which original documents does the office hold?"],
    timeline: [{ at: "2026-11-16", label: "Signed delivery", letterId: "ltr1" },
      { at: "2026-11-10", label: "Letter dated", letterId: "ltr1" }] },
  letters: [{ id: "ltr1", title: "Wezwanie do przedłożenia dokumentów", office: cover.office,
    caseReference: cover.caseReference, letterDate: "2026-11-10", summary: "The office requests documents.",
    asks: ["Marriage certificate translation"], maskedText: "[NAME] w terminie 14 dni od dnia doręczenia",
    files: [{ id: "file1", name: "wezwanie.pdf", contentType: "application/pdf" }],
    deadline: { period: { amount: 14, unit: "days" }, from: "delivery", quote: "w terminie 14 dni",
      fixedDate: null, delivery: { kind: "signed", date: "2026-11-16" } } }],
};

describe("pure adviser summary", () => {
  const date = "2026-11-27";
  it.each([
    [{ kind: "signed", date }, "Signed for on 27 Nov 2026"],
    [{ kind: "delivered", date }, "Delivered on 27 Nov 2026"],
    [{ kind: "picked_up", date }, "Collected from the post office on 27 Nov 2026"],
    [{ kind: "notice", firstNoticeDate: date }, "Uncollected post, first collection notice left on 27 Nov 2026"],
    [{ kind: "not_collected", firstNoticeDate: date }, "Uncollected post, first collection notice left on 27 Nov 2026"],
    [{ kind: "electronic", date }, "Received electronically on 27 Nov 2026"],
    [{ kind: "electronic", date, channel: "e_doreczenia" }, "Received in e-Doręczenia on 27 Nov 2026"],
    [{ kind: "electronic_opened", date, channel: "e_urzad_skarbowy" }, "Opened in e-Urząd Skarbowy on 27 Nov 2026"],
    [{ kind: "electronic_opened", date }, "Opened electronically on 27 Nov 2026"],
    [{ kind: "electronic_unopened", arrivalDate: date, channel: "e_doreczenia" },
      "Arrived in e-Doręczenia on 27 Nov 2026 and remained unopened"],
  ] as const)("describes a %j receipt without internal names or IDs", (delivery, description) => {
    const letter = pack.letters[0];
    const { summary } = buildAdviserPack({
      ...pack,
      letters: [{ ...letter, deadline: { ...letter.deadline, delivery } }],
      case: { ...pack.case, openTasks: [{ id: "task_confirm", letterId: letter.id,
        title: "Confirm the translation", detail: "Contact the translator" }] },
    });
    expect(summary).toContain(`Delivery: ${description}`);
    expect(summary).toContain(`Confirm the translation (${letter.title})`);
    expect(summary).not.toMatch(/\b\w+_\w+\b|firstNoticeDate|arrivalDate|letterId|ltr1|file1|spouse1/);
  });
  it("formats the generation instant using the viewer's local date and clock", () => {
    const { summary } = buildAdviserPack({ ...pack, generatedAt: "2026-11-27T04:15:00Z" }, "America/Los_Angeles");
    expect(summary).toContain("Generated: 26 Nov 2026, 20:15 (America/Los_Angeles)");
  });
  it("includes source letters, delivery, counted dates, maths, documents and questions", () => {
    const before = JSON.stringify(pack);
    const r = buildAdviserPack(pack);
    expect(r.data.letters[0].calculation).toMatchObject({ dueDate: "2026-11-30", deliveryDate: "2026-11-16" });
    expect(r.summary).toContain("Day 1 is Tuesday, 17 November 2026");
    expect(r.summary).toContain("Source clause: w terminie 14 dni");
    expect(r.summary).toContain("Ordynacja podatkowa art. 12");
    expect(r.summary).toContain("Sworn translation — requested; owner: Anika");
    expect(r.summary).toContain("Which original documents");
    expect(r.data.letters[0].maskedText).toContain("[NAME]");
    expect(r.summary).toContain("wezwanie.pdf");
    expect(r.data.case.timeline[0].at).toBe("2026-11-10");
    expect(JSON.stringify(pack)).toBe(before);
    expect(buildAdviserPack(pack)).toEqual(r);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("preserves unknown delivery and fixed-date warnings for an adviser", () => {
    const unknown = structuredClone(pack);
    unknown.letters[0].deadline.delivery = null;
    expect(buildAdviserPack(unknown).summary).toContain("Deadline: Not calculated");
    const fixed = structuredClone(unknown);
    fixed.letters[0].deadline.fixedDate = "2026-12-05";
    expect(buildAdviserPack(fixed).summary).toContain("application to an office-written date is unsettled");
    expect(buildAdviserPack(fixed).data.letters[0].calculation.dueDate).toBe("2026-12-05");
  });
  it("supports empty cases, and validates dates and document status", () => {
    expect(buildAdviserPack({ ...pack, letters: [], case: { ...pack.case,
      documents: [], timeline: [], openQuestions: [] } }).summary).toContain("None recorded.");
    expect(() => buildAdviserPack({ ...pack, today: "2026-02-30" })).toThrow();
    expect(() => buildAdviserPack({ ...pack, generatedAt: "later" })).toThrow();
  });
});
