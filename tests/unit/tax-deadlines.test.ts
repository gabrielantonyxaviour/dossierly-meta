import "./tax-test-guard";
import { describe, expect, it } from "vitest";
import { computeTaxDeadline, DeadlineInputError } from "@/lib/legal/tax/deadlines";
import { taxCitation, POSTING_RULE } from "@/lib/legal/tax/articles";
import type { TaxDeadlineInput, TaxDelivery } from "@/lib/legal/tax/types";

const signed = (date: string): TaxDelivery => ({ kind: "signed", date });
const run = (start: TaxDeadlineInput["start"], overrides: Partial<TaxDeadlineInput> = {}) =>
  computeTaxDeadline({ start, period: { amount: 14, unit: "days" },
    quote: "w terminie 14 dni od dnia doręczenia", today: "2026-11-17", ...overrides });

describe("Ordynacja counting, including Duly's day-count cases", () => {
  it("excludes the starting day and shows the posting rule and source quotes", () => {
    const r = run(signed("2026-11-16"));
    expect(r).toMatchObject({ deliveryDate: "2026-11-16", startDate: "2026-11-16",
      dueDate: "2026-11-30", daysLeft: 13, postingRule: POSTING_RULE });
    expect(r.steps.join(" ")).toContain("Day 1 is Tuesday, 17 November 2026");
    expect(r.steps.join(" ")).toContain("w terminie 14 dni od dnia doręczenia");
    expect(r.citations).toContainEqual(taxCitation("12.1"));
    expect(r.citations.every((c) => !c.label.includes("KPA"))).toBe(true);
    expect(r.postingRule).toContain("India");
    expect(r.postingRule).toContain("proof of receipt before");
  });

  it.each([
    ["2026-11-14", "2026-11-30"], ["2026-11-15", "2026-11-30"], // Saturday, Sunday
    ["2026-10-18", "2026-11-02"], // 1 November
    ["2026-10-28", "2026-11-12"], // 11 November
    ["2026-12-10", "2026-12-28"], // Christmas Eve through Sunday
    ["2024-12-10", "2024-12-24"], // before Christmas Eve became a holiday
    ["2027-03-15", "2027-03-30"], // Easter Monday
    ["2026-12-23", "2027-01-07"], // year end, Epiphany
    ["2026-10-20", "2026-11-03"], // month end
  ])("delivery %s gives %s after 14 days", (delivery, expected) => {
    expect(run(signed(delivery)).dueDate).toBe(expected);
  });

  it.each([
    ["2026-10-28", 2, "weeks", "2026-11-12"],
    ["2026-01-31", 1, "months", "2026-03-02"], // February clamp, then weekend
    ["2028-01-31", 1, "months", "2028-02-29"], // leap year
    ["2026-12-31", 2, "months", "2027-03-01"],
    ["2026-10-01", 1, "months", "2026-11-02"], // holiday
    ["2026-10-11", 1, "months", "2026-11-12"],
    ["2026-11-24", 1, "months", "2026-12-28"],
  ] as const)("%s + %i %s gives %s", (date, amount, unit, dueDate) => {
    const r = run(signed(date), { period: { amount, unit } });
    expect(r.dueDate).toBe(dueDate);
    expect(r.citations).toContainEqual(taxCitation(unit === "weeks" ? "12.2" : "12.3"));
  });
});

describe("delivery evidence", () => {
  it.each(["picked_up", "electronic_opened"] as const)("uses actual %s receipt", (kind) => {
    expect(run({ kind, date: "2026-11-23" }).dueDate).toBe("2026-12-07");
  });
  it("derives awizo day 14 and never shifts deemed delivery over a weekend", () => {
    expect(run({ kind: "not_collected", firstNoticeDate: "2026-11-02" }))
      .toMatchObject({ deliveryDate: "2026-11-16", dueDate: "2026-11-30" });
    const r = run({ kind: "not_collected", firstNoticeDate: "2026-11-07" });
    expect(r).toMatchObject({ deliveryDate: "2026-11-21", dueDate: "2026-12-07" });
    expect(r.warnings.join(" ")).toContain("only counts as delivered");
    expect(r.citations).toContainEqual(taxCitation("150.4"));
  });
  it("uses distinct electronic presumptions, defaulting to earlier e-US", () => {
    for (const channel of [undefined, "e_urzad_skarbowy", "e_doreczenia"] as const) {
      const ade = channel === "e_doreczenia";
      expect(run({ kind: "electronic_unopened", arrivalDate: "2026-11-02", channel }))
        .toMatchObject({ deliveryDate: ade ? "2026-11-17" : "2026-11-16",
          dueDate: ade ? "2026-12-01" : "2026-11-30" });
    }
  });
  it("does not shift electronic presumed delivery on holidays", () => {
    expect(run({ kind: "electronic_unopened", arrivalDate: "2026-12-10" }).deliveryDate).toBe("2026-12-24");
    expect(run({ kind: "electronic_unopened", arrivalDate: "2026-12-09", channel: "e_doreczenia" })
      .deliveryDate).toBe("2026-12-24");
  });
});

describe("fixed dates, missing evidence, warnings and validation", () => {
  it("keeps a printed working date or Saturday, warning only on the latter", () => {
    const r = run(null, { fixedDate: "2026-12-05", period: null });
    expect(r).toMatchObject({ dueDate: "2026-12-05", deliveryDate: null });
    expect(r.warnings.join(" ")).toContain("Monday, 7 December 2026");
    expect(run(null, { fixedDate: "2026-12-02", period: null }).warnings).toEqual([]);
  });
  it("counts from the letter date with a warning", () => {
    const r = run({ kind: "letter_date", date: "2026-11-16" });
    expect(r.dueDate).toBe("2026-11-30");
    expect(r.warnings.join(" ")).toContain("its own date");
  });
  it("does not invent a start or a period", () => {
    expect(run(null).dueDate).toBeNull();
    expect(run(null).warnings.join(" ")).toContain("how the letter reached");
    expect(run(signed("2026-11-16"), { period: null }).dueDate).toBeNull();
  });
  it("surfaces restoration as a fact, and flags today or a short remaining period", () => {
    const r = run(signed("2026-11-16"), { today: "2026-12-10" });
    expect(r.daysLeft).toBe(-10);
    expect(r.warnings.join(" ")).toMatch(/art. 162.*without the person's fault.*7 days/);
    expect(r.citations).toContainEqual(taxCitation("162.2"));
    expect(run(signed("2026-11-16"), { today: "2026-11-30" }).warnings.join(" ")).toContain("ends today");
    expect(run(signed("2026-11-16"), { today: "2026-11-28" }).warnings.join(" ")).toContain("Only 2 days");
  });
  it("flags contradictory dates and is deterministic without a clock", () => {
    expect(run(signed("2026-11-10"), { letterDate: "2026-11-12" }).warnings.join(" "))
      .toContain("before the date printed");
    expect(run(signed("2026-11-20")).warnings.join(" ")).toContain("in the future");
    expect(run(signed("2026-11-16"), { today: undefined })).toEqual(run(signed("2026-11-16"), { today: undefined }));
  });
  it.each(["2026-02-30", "garbage", "2026-13-01"])("rejects invalid date %s", (date) => {
    expect(() => run(signed(date))).toThrow(DeadlineInputError);
    expect(() => run(null, { fixedDate: date })).toThrow(DeadlineInputError);
    expect(() => run(null, { today: date })).toThrow(DeadlineInputError);
  });
  it.each([0, -1, 1.5, 1001, Number.NaN])("rejects period %s", (amount) => {
    expect(() => run(signed("2026-11-16"), { period: { amount, unit: "days" } })).toThrow(DeadlineInputError);
  });
});
