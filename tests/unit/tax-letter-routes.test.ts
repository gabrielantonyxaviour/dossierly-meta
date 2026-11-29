import "./tax-test-guard";
import { beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/letters/adviser-pack/route";
import { POST } from "@/app/api/letters/draft/route";
import { createAccountUser, sessionCookie } from "@/lib/server/session";
import { getEnv } from "@/lib/server/env";
import { caseClient } from "@/lib/case/client";
import { nextStep } from "@/lib/case/next-step";
import { currentStage } from "@/lib/residence/stage";
import { commitLook } from "@/lib/look/commit";
import { toLookRead } from "@/lib/look/read";
import type { LookRecord } from "@/lib/look/store";
import { taxCitation } from "@/lib/legal/tax/articles";

const mock = vi.hoisted(() => ({ userId: "", record: {} as LookRecord, model: vi.fn() }));
vi.mock("@/lib/look/store", () => ({ loadLook: async () => mock.record }));
vi.mock("@/lib/model", async (original) => ({ ...await original<typeof import("@/lib/model")>(), runModel: mock.model }));

const office = "Pierwszy Urząd Skarbowy w Krakowie";
const residence = { office: "Małopolski Urząd Wojewódzki", caseNumber: "WSC-II-P.6151.50112.2026" };
const taxRef = "US-KR.4210.305.2026";
const lookId = "lk_taxphoto123";
const photoId = `doc_${lookId}`;
const fact = (value: string) => ({ value, source: { type: "user", ref: null }, confirmedByUser: true });
let cookie: string;
const post = (documentId: string) => POST(new Request("https://case.test/api/letters/draft", {
  method: "POST", headers: { cookie }, body: JSON.stringify({ documentId }),
}));
const pack = (id: string, timeZone?: string) => {
  const zone = timeZone === undefined ? "" : `&timeZone=${encodeURIComponent(timeZone)}`;
  return GET(new Request(`https://case.test/api/letters/adviser-pack?person=me&documentId=${id}${zone}`,
    { headers: { cookie } }));
};

beforeEach(async () => {
  mock.userId = crypto.randomUUID();
  await createAccountUser(getEnv(), mock.userId, "device");
  cookie = (await sessionCookie(mock.userId, getEnv())).split(";")[0];
  mock.model.mockReset();
  const c = caseClient(mock.userId);
  await c.patchFacts({ office: fact(residence.office), caseNumber: fact(residence.caseNumber) });
  await c.patchProfile({ residenceStage: "waiting" });
  const read = toLookRead({ kind: "letter", readable: true, title: "Request for supporting documents", authorityFamily: "tax",
    letterType: "tax_documents", facts: { office, caseNumber: taxRef, filedAt: "2026-11-03" },
    letter: { dateOnLetter: "2026-11-10", asks: ["Certified translation"], asksLocal: ["Tłumaczenie przysięgłe"], legalBasis: null,
      deadlineRule: { amount: 14, unit: "days", from: "delivery", quote: "w terminie 14 dni" },
      appointment: { date: "2026-12-10", purpose: "Tax office visit" } },
  }, []);
  mock.record = { lookId, read: { ...read, lookId }, imageKey: "synthetic.png", createdAt: "2026-11-16T11:00:00Z",
    userId: mock.userId, mime: "image/png", size: { w: 500, h: 800 } };
});
const photo = () => commitLook({} as never, mock.userId, { lookId, delivery: { kind: "signed", date: "2026-11-16" } });

it("keeps photo facts on the letter and ranks its deadline for the home next step without moving residence", async () => {
  const c = caseClient(mock.userId);
  const before = (await c.snapshot()).facts;
  await c.create("deadlines", { title: "Residence application", dueDate: "2026-12-07" });
  expect((await photo()).factsWritten).toEqual([]);
  const s = await c.snapshot();
  expect(s.facts).toEqual(before);
  expect(s.documents[0].extractedFields).toMatchObject({ office, caseNumber: taxRef, authorityFamily: "tax" });
  expect(s.deadlines[0]).toMatchObject({ engine: "ordynacja", dueDate: "2026-11-30" });
  const now = new Date("2026-11-20T12:00:00Z");
  expect(nextStep(s, now)).toMatchObject({ kind: "deadline", id: s.deadlines[0].id, daysLeft: 10 });
  expect(currentStage(s, now)).toBe("waiting");
  for (const stage of ["prepare", "file"] as const) {
    expect(currentStage({ ...s, profile: { ...s.profile, residenceStage: stage } }, now)).toBe(stage);
  }
});

it("lets another issuer use KPA without writing residence facts or advancing the stage", async () => {
  const r = mock.record.read;
  r.authorityFamily = "other";
  r.facts.office = "Zakład Ubezpieczeń Społecznych";
  r.letter!.legalBasis = "art. 50 § 1 KPA";
  expect((await photo()).factsWritten).toEqual([]);
  const s = await caseClient(mock.userId).snapshot();
  expect(s.documents[0].extractedFields.authorityFamily).toBe("other");
  expect(s.deadlines[0].engine).toBe("kpa");
  expect(currentStage(s)).toBe("waiting");
});

it("returns a Polish procedural tax reply and all three sending routes without invoking a model", async () => {
  await photo();
  const c = caseClient(mock.userId);
  await c.create("documents", {
    id: "original_watch_reply", kind: "letter", source: "agent", title: "Reply to the office",
    extractedFields: { draft: "Pierwotna odpowiedź", triggeredBy: photoId },
  });
  const res = await post(photoId);
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body).toMatchObject({ authority: "tax", letterTitle: expect.any(String),
    drafts: [{ kind: "reply", language: "pl", to: office, subject: expect.stringContaining(taxRef) }] });
  expect(body.drafts[0].body).toContain(office);
  expect(body.drafts[0].body).toContain("1. Tłumaczenie przysięgłe");
  expect(body.drafts[0].body).not.toContain(residence.caseNumber);
  await c.create("documents", { title: "Certified translation", kind: "other", status: "have" });
  await c.create("documents", { title: "Unrelated document", kind: "other", status: "have" });
  const held = await (await post(photoId)).json();
  expect(held.drafts[0].body).toContain("1. Tłumaczenie przysięgłe");
  expect(held.drafts[0].body).not.toContain("Unrelated document");
  const drafts = (await c.list("documents")).filter((doc) => doc.extractedFields.triggeredBy === photoId);
  expect(drafts).toMatchObject([{ id: "original_watch_reply", title: held.drafts[0].title }]);
  for (const channel of ["Poczta Polska", "e-Urząd Skarbowy", "e-Doręczenia", "art. 12 §6"]) {
    expect(body.sendSteps.join(" ")).toContain(channel);
  }
  expect(mock.model).not.toHaveBeenCalled();
});

it("keeps the residence reply shape and enforces the source office even when the model returns another one", async () => {
  const c = caseClient(mock.userId);
  await c.create("documents", { id: "res", title: "Residence summons", kind: "letter",
    extractedFields: { office: "Urząd do Spraw Cudzoziemców" } });
  mock.model.mockResolvedValue({ data: { letterTitle: "Residence summons", reply: {
    to: residence.office, body: "Treść", language: "pl", subject: "Odpowiedź" }, institution: null } });
  const res = await post("res");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ letterTitle: "Residence summons", drafts: [{ to: "Urząd do Spraw Cudzoziemców",
    title: "Reply to the office", kind: "reply", subject: "Odpowiedź", language: "pl", body: "Treść" }] });
  expect(mock.model).toHaveBeenCalledWith(expect.objectContaining({ origin: "user" }),
    expect.objectContaining({ requiredProvider: "anthropic" }));
});

it("packs every source tax letter, evidence, quoted calculation and linked open work only", async () => {
  await photo();
  const c = caseClient(mock.userId);
  await c.create("documents", { id: "old", title: "Previous tax inquiry", kind: "letter",
    extractedFields: { authorityFamily: "tax", requested: "Rental receipts" } });
  await c.create("documents", { id: "res", title: "Residence summons", kind: "letter" });
  await c.create("tasks", { title: "Unrelated task" });
  await c.create("tasks", { title: "Finished task", status: "done", letterId: photoId });
  const res = await pack(photoId);
  expect(res.status).toBe(200);
  const { data, summary } = await res.json();
  expect(data.letters.map((l: { id: string }) => l.id)).toEqual([photoId, "old"]);
  expect(data.letters[0]).toMatchObject({ office, caseReference: taxRef, letterDate: "2026-11-10",
    asks: ["Certified translation"], deadline: { delivery: { kind: "signed", date: "2026-11-16" } },
    calculation: { dueDate: "2026-11-30", citations: expect.arrayContaining([taxCitation("12.1")]) } });
  expect(data.letters[1].calculation.dueDate).toBeNull();
  expect(data.case.openTasks).toEqual([expect.objectContaining({ letterId: photoId, title: "Certified translation" })]);
  expect(summary).toContain(taxCitation("12.1").quote);
  expect(summary).toContain("Rental receipts");
  expect(summary).toContain("(Europe/Warsaw)");
  expect(summary).not.toMatch(/Residence summons|Unrelated task|Finished task|doc_lk_|synthetic\.png/);
});

it.each([
  ["Asia/Kolkata", "Asia/Kolkata"], ["Europe/Invented", "Europe/Warsaw"], ["+05:30", "Europe/Warsaw"],
])("serves the pack in the validated viewer zone for %s", async (query, expected) => {
  await photo();
  const res = await pack(photoId, query);
  expect(res.status).toBe(200);
  const { data, summary } = await res.json();
  const generated = new Intl.DateTimeFormat("en-GB", { timeZone: expected, dateStyle: "medium", timeStyle: "short" });
  expect(summary).toContain(`Generated: ${generated.format(new Date(data.generatedAt))} (${expected})`);
});

it("validates the input, limits lookup to the authenticated case and rejects residence letters", async () => {
  await caseClient("another-case").create("documents", { id: "foreign", kind: "letter", title: "Private inquiry" });
  await caseClient(mock.userId).create("documents", { id: "res", kind: "letter", title: "Residence summons" });
  for (const [id, status, code] of [["bad%20id", 400, "invalid_request"], ["foreign", 404, "letter_not_found"],
    ["res", 400, "not_tax_letter"]] as const) {
    const res = await pack(id);
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ error: expect.any(String), code });
  }
});

it("reads old deadline rows and preserves recorded maths when original delivery evidence was never stored", async () => {
  const c = caseClient(mock.userId);
  await c.create("documents", { id: "oldtax", kind: "letter", title: "Old tax letter",
    extractedFields: { authorityFamily: "tax", office } });
  await c.create("deadlines", { title: "Old deadline", triggeredBy: "oldtax", dueDate: "2026-11-30",
    computation: { steps: ["Day 14 was 2026-11-30."], rule: "Ordynacja podatkowa art. 12", legalRefUrl: null } });
  const s = await c.snapshot();
  expect(s.deadlines[0].engine).toBe("ordynacja");
  const result = await (await pack("oldtax")).json();
  expect(result.data.letters[0]).toMatchObject({ calculation: { dueDate: null, deliveryDate: null },
    recordedDeadline: { dueDate: "2026-11-30" } });
  expect(result.summary).toContain("Previously recorded deadline: 2026-11-30");
});
