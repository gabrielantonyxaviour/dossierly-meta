import "./tax-test-guard";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authorityForLetter, type AuthorityFamily } from "@/lib/legal/authority";
import { computeAuthorityDeadline } from "@/lib/legal/letter-deadline";
import * as kpa from "@/lib/legal/deadlines";
import * as tax from "@/lib/legal/tax/deadlines";
import { toLookRead, RawRead } from "@/lib/look/read";
import { computeDeadline } from "@/lib/features/deadline";
import { LetterSchema } from "@/lib/schemas";
import { buildFindings } from "@/lib/onboarding/findings";
import { extractionSchema } from "@/lib/onboarding/extract";
import type { MessageBody } from "@/lib/onboarding/inbox";

const input = { start: { kind: "delivery" as const, date: "2026-11-16" },
  period: { amount: 14, unit: "days" as const }, legalBasis: "art. 64 §2 KPA" };
const msg: MessageBody = { id: "inb_taxfixture", from: "Office <office@example.test>", subject: "Wezwanie",
  receivedAt: "2026-11-25T11:00:00Z", text: "", images: [], attachments: [] };
beforeEach(() => vi.restoreAllMocks());

describe("authority routing", () => {
  it.each(["tax", "residence", "other"] as const)("sends %s only to its own engine", (family) => {
    const k = vi.spyOn(kpa, "computeKpaDeadline");
    const t = vi.spyOn(tax, "computeTaxDeadline");
    const r = computeAuthorityDeadline(family, input);
    expect(k).toHaveBeenCalledTimes(family === "residence" ? 1 : 0);
    expect(t).toHaveBeenCalledTimes(family === "tax" ? 1 : 0);
    if (family === "other") expect(r).toBeNull();
    else expect(r?.rule).toContain(family === "tax" ? "Ordynacja" : "KPA");
  });
  it.each([
    ["Urząd Skarbowy Warszawa-Ursynów", "tax"], ["Naczelnik Urzędu Skarbowego", "tax"],
    ["Izba Administracji Skarbowej", "tax"], ["KAS", "tax"], ["e-Urząd Skarbowy", "tax"],
    ["Wojewoda Mazowiecki", "residence"], ["UdSC", "residence"],
    ["Wydział Spraw Cudzoziemców", "residence"],
  ] as const)("recognises issuing header %s", (office, family) => {
    expect(authorityForLetter("other", office)).toBe(family);
    expect(authorityForLetter(family === "tax" ? "residence" : "tax", office)).toBe(family);
  });
  it("keeps legacy residence reads compatible, and never assumes a new other authority is KPA", () => {
    expect(authorityForLetter(undefined)).toBe("residence");
    expect(authorityForLetter("other", "Urząd Miasta")).toBe("other");
    expect(computeAuthorityDeadline("residence", { ...input,
      start: { kind: "electronic_unopened", arrivalDate: "2026-11-02", channel: "e_urzad_skarbowy" } })).toBeNull();
  });
  it("normalises tax photo reads with a type, fixed date and family", () => {
    const raw = RawRead.parse({ kind: "letter", readable: true, authorityFamily: "tax", letterType: "tax_return_correction",
      facts: { office: "Urząd Skarbowy" }, letter: { deadlineRule: { fixedDate: "2026-12-05" } } });
    const r = toLookRead(raw, []);
    expect(r).toMatchObject({ authorityFamily: "tax", letterType: "tax_return_correction",
      letter: { deadlineRule: { fixedDate: "2026-12-05", amount: null } } });
  });
  it.each(["tax", "residence", "other"] as const)("routes the legacy features path for %s", (family) => {
    const r = computeDeadline({ authorityFamily: family, language: "en", deliveryDate: "2026-11-16",
      letterDate: null, rule: { days: 14, from: "delivery", quote: "14 dni" } });
    if (family === "other") expect(r).toBeNull();
    else {
      expect(r?.date).toBe("2026-11-30");
      if (family === "tax") {
        expect(r?.steps.join(" ")).toContain("Ordynacja");
        expect(r?.steps.join(" ")).not.toContain("KPA");
      }
    }
  });
  it("reads month and fixed-date tax rules through the shared letter schema", () => {
    const letter = LetterSchema.parse({ readable: true, kind: "tax_documents", authorityFamily: "tax",
      deadlineRule: { days: null, amount: 1, unit: "months", from: "delivery", quote: "miesiąca" } });
    expect(computeDeadline({ rule: letter.deadlineRule, authorityFamily: letter.authorityFamily,
      language: "en", letterDate: null, deliveryDate: "2028-01-31" })?.date).toBe("2028-02-29");
    expect(computeDeadline({ rule: { ...letter.deadlineRule, fixedDate: "2026-12-05" }, authorityFamily: "tax",
      language: "en", letterDate: null, deliveryDate: "2028-01-31" })?.date).toBe("2026-12-05");
  });
});

describe("forwarded tax mail (the inbound worker's actual finding builder)", () => {
  const extract = (family: AuthorityFamily, delivery: unknown = { kind: "signed", date: "2026-11-16" }) =>
    extractionSchema.parse({ relevant: true, authorityFamily: family, letterType: "tax_documents",
      facts: { office: family === "tax" ? "Urząd Skarbowy" : family === "residence" ? "UdSC" : "Urząd Miasta" },
      delivery, deadline: { title: "Reply to the office", days: 14, from: "delivery",
        letterDate: "2026-11-10", statedDate: null, quote: "14 dni", consequence: "", legalBasis: null } });
  it.each(["tax", "residence", "other"] as const)("uses %s rules without crossing authorities", (family) => {
    const k = vi.spyOn(kpa, "computeKpaDeadline");
    const out = buildFindings(msg, extract(family), "en");
    const d = out.findings.find((f) => f.kind === "deadline");
    expect(out.authorityFamily).toBe(family);
    if (family === "tax") {
      expect(d).toMatchObject({ dueDate: "2026-11-30", rule: expect.stringContaining("Ordynacja") });
      expect(JSON.stringify(d)).not.toContain("KPA");
      expect(k).not.toHaveBeenCalled();
    } else if (family === "other") expect(d).toBeUndefined();
    else expect(d?.rule).toContain("KPA");
  });
  it("does not use the forwarding timestamp when tax delivery is unknown", () => {
    expect(buildFindings(msg, extract("tax", null), "en").findings.some((f) => f.kind === "deadline")).toBe(false);
  });
  it("counts electronic presumptions, week/month periods and preserves fixed printed dates", () => {
    const x = extract("tax", { kind: "electronic_unopened", arrivalDate: "2026-11-02", channel: "e_doreczenia" });
    expect(buildFindings(msg, x, "en").findings.find((f) => f.kind === "deadline"))
      .toMatchObject({ dueDate: "2026-12-01" });
    for (const unit of ["weeks", "months"] as const) {
      const d = { ...x.deadline!, days: null, amount: 1, unit };
      expect(buildFindings(msg, { ...x, deadline: d }, "en").findings.find((f) => f.kind === "deadline"))
        .toMatchObject({ dueDate: unit === "weeks" ? "2026-11-24" : "2026-12-17" });
    }
    expect(buildFindings(msg, { ...x, deadline: { ...x.deadline!, statedDate: "2026-12-05" } }, "en")
      .findings.find((f) => f.kind === "deadline")).toMatchObject({ dueDate: "2026-12-05" });
  });
});

describe("unplaced authority citing the KPA", () => {
  it("still gets the KPA deadline engine", () => {
    expect(authorityForLetter("other", "Zakład Ubezpieczeń Społecznych", "art. 50 § 1 KPA")).toBe("residence");
    expect(authorityForLetter("other", "Sąd Rejonowy", null)).toBe("other");
  });
});
