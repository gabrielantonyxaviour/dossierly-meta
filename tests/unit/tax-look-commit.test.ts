import "./tax-test-guard";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LookRead, CommitRequest } from "@/lib/look/types";
import type { LookRecord } from "@/lib/look/store";

const state = vi.hoisted(() => ({ record: null as LookRecord | null,
  items: new Map<string, Record<string, unknown>>(), facts: {} as Record<string, unknown> }));
vi.mock("@/lib/look/store", () => ({ loadLook: async () => state.record }));
vi.mock("@/lib/case/client", async (original) => {
  const real = await original<typeof import("@/lib/case/client")>();
  return { ...real, caseClient: () => ({
    snapshot: async () => ({ documents: [],
      profile: { city: "Warsaw", phone: { callsEnabled: false, verified: false } } }),
    create: async (kind: string, item: Record<string, unknown>) => {
      const key = `${kind}:${item.id}`;
      if (state.items.has(key)) throw new real.CaseClientError(409, "exists");
      state.items.set(key, item);
      return item;
    },
    patch: async (kind: string, id: string, patch: Record<string, unknown>) => {
      const key = `${kind}:${id}`;
      state.items.set(key, { ...state.items.get(key), ...patch });
    },
    patchFacts: async (facts: Record<string, unknown>) => { state.facts = facts; },
  }) };
});
import { commitLook } from "@/lib/look/commit";
import { commitFindings, letterIdFor } from "@/lib/onboarding/commit";
import { buildFindings } from "@/lib/onboarding/findings";
import { extractionSchema } from "@/lib/onboarding/extract";
import { TAX_SOURCE_URL } from "@/lib/legal/tax/articles";

const lookId = "lk_taxfixture123";
const read = (family: "tax" | "residence" | "other"): LookRead => ({
  lookId, kind: "letter", authorityFamily: family, letterType: "tax_documents", title: "Request for documents",
  summary: "The office asks for documents.", actions: [], items: [], readable: true, uncertain: [],
  facts: { office: family === "tax" ? "Urząd Skarbowy" : family === "residence" ? "UdSC" : "Urząd Miasta" },
  letter: { dateOnLetter: "2026-11-10", asks: ["Translation"], asksLocal: ["Tłumaczenie"], legalBasis: null,
    deadlineRule: { amount: 14, unit: "days", from: "delivery", quote: "w terminie 14 dni" } },
});
const record = (r: LookRead): LookRecord => ({ lookId, userId: "tax_test_user", createdAt: "2026-11-17T12:00:00Z",
  size: { w: 1000, h: 2000 }, mime: "image/png", imageKey: "synthetic.png", read: r });
const commit = (delivery?: CommitRequest["delivery"]) => commitLook({} as never, "tax_test_user", { lookId, delivery });

describe("Look commit chooses and persists the authority's calculation", () => {
  beforeEach(() => { state.items.clear(); state.facts = {}; state.record = record(read("tax")); });
  it.each(["tax", "residence", "other"] as const)("persists %s without crossing engines", async (family) => {
    state.record = record(read(family));
    const r = await commit({ kind: "delivered", date: "2026-11-16" });
    expect(state.items.get(`documents:doc_${lookId}`)).toMatchObject({
      extractedFields: { authorityFamily: family, letterType: "tax_documents" },
    });
    if (family === "other") expect(r.deadline).toBeNull();
    else {
      expect(r.deadline?.dueDate).toBe("2026-11-30");
      expect(r.deadline?.rule).toContain(family === "tax" ? "Ordynacja" : "KPA");
      expect(state.items.get(`deadlines:ddl_${lookId}`)).toMatchObject({ dueDate: "2026-11-30" });
    }
  });
  it("supports awizo and both unopened electronic channels via the commit contract", async () => {
    const a = await commit({ kind: "notice", firstNoticeDate: "2026-11-07" });
    expect(a.deadline).toMatchObject({ startDate: "2026-11-21", dueDate: "2026-12-07" });
    const b = await commit({ kind: "electronic_unopened", arrivalDate: "2026-11-02" });
    expect(b.deadline).toMatchObject({ startDate: "2026-11-16", dueDate: "2026-11-30" });
    const c = await commit({ kind: "electronic_unopened", arrivalDate: "2026-11-02", channel: "e_doreczenia" });
    expect(c.deadline).toMatchObject({ startDate: "2026-11-17", dueDate: "2026-12-01" });
    expect(state.items.size).toBe(4); // same document, deadline, task and event updated by each commit
  });
  it("retains a fixed printed Saturday without delivery, and saves the §5 warning", async () => {
    state.record!.read.letter!.deadlineRule = { amount: null, unit: null, from: null,
      quote: "do dnia 5 grudnia 2026 r.", fixedDate: "2026-12-05" };
    const r = await commit();
    expect(r.deadline?.dueDate).toBe("2026-12-05");
    expect(r.deadline?.steps.join(" ")).toContain("application to an office-written date is unsettled");
    expect(r.deadline?.steps.join(" ")).toContain("proof of receipt before the deadline ends");
  });
  it("uses month terms and the corrected letter date", async () => {
    state.record!.read.letter!.deadlineRule = { amount: 1, unit: "months", from: "letter_date", quote: "miesiąca" };
    const r = await commitLook({} as never, "tax_test_user", { lookId, corrections: { dateOnLetter: "2028-01-31" } });
    expect(r.deadline?.dueDate).toBe("2028-02-29");
  });
  it("does not assume delivery is the start if the tax letter's start clause is unknown", async () => {
    state.record!.read.letter!.deadlineRule.from = null;
    expect((await commit({ kind: "delivered", date: "2026-11-16" })).deadline).toBeNull();
  });
  it("rejects bad dates before any writes and returns a safe API error", async () => {
    await expect(commit({ kind: "delivered", date: "2026-02-30" }))
      .rejects.toMatchObject({ status: 400, code: "invalid_delivery" });
    expect(state.items.size).toBe(0);
    expect(state.facts).toEqual({});
  });
  it("retains tax classification and a tax legal link when saving inbox findings", async () => {
    const msg = { id: "inb_taxsave", from: "Urząd Skarbowy", subject: "Wezwanie",
      receivedAt: "2026-11-17T12:00:00Z", text: "", images: [], attachments: [] };
    const extraction = extractionSchema.parse({ relevant: true, authorityFamily: "tax",
      letterType: "tax_documents", facts: {}, delivery: { kind: "signed", date: "2026-11-16" },
      deadline: { title: "Reply to the tax office", days: 14, from: "delivery", letterDate: null,
        statedDate: null, quote: "14 dni", legalBasis: null, consequence: "" } });
    const r = buildFindings(msg, extraction, "en");
    await commitFindings({} as never, { userId: "tax_test_user", accountId: "tax_test_user" },
      { findings: r.findings, summaries: [], addToCalendar: false });
    expect(state.items.get(`documents:${letterIdFor(msg.id)}`)).toMatchObject({
      title: "Tax office: request for documents (wezwanie do przedłożenia dokumentów)", extractedFields: { authorityFamily: "tax",
        letterType: "tax_documents" },
    });
    const deadline = [...state.items.entries()].find(([key]) => key.startsWith("deadlines:"))?.[1];
    expect(deadline).toMatchObject({ dueDate: "2026-11-30", computation: { legalRefUrl: TAX_SOURCE_URL } });
    expect(fetch).not.toHaveBeenCalled();
  });
});

it("files older inbox fact findings on the issuing letter even when the reader sent no family", async () => {
  state.items.clear();
  state.facts = { caseNumber: "WSC-II-P.6151.50112.2026", office: "Małopolski Urząd Wojewódzki" };
  const source = { messageId: "mail_legacy", subject: "Wezwanie", from: "Kancelaria",
    receivedAt: "2026-11-17T12:00:00Z" };
  await commitFindings({} as never, { userId: "tax_test_user", accountId: "tax_test_user" }, {
    summaries: [], addToCalendar: false, findings: [
      { id: "fct_legacy1", kind: "fact", key: "office", label: "Office", value: "Pierwszy Urząd Skarbowy w Krakowie", source },
      { id: "fct_legacy2", kind: "fact", key: "caseNumber", label: "Reference", value: "US-KR.4210.305.2026", source },
    ],
  });
  expect(state.facts).toEqual({ caseNumber: "WSC-II-P.6151.50112.2026", office: "Małopolski Urząd Wojewódzki" });
  expect(state.items.get(`documents:${letterIdFor(source.messageId)}`)).toMatchObject({
    extractedFields: { office: "Pierwszy Urząd Skarbowy w Krakowie", caseNumber: "US-KR.4210.305.2026", authorityFamily: "tax" },
  });
});
