import "./tax-test-guard";
import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/letters/delivery/route";
import { POST as draft } from "@/app/api/letters/draft/route";
import { caseClient } from "@/lib/case/client";
import { taxConfirmation } from "@/lib/legal/letter-confirmation";
import type { TaxDeadlineEvidence } from "@/lib/legal/tax/evidence";
import { createAccountUser, sessionCookie } from "@/lib/server/session";
import { getEnv } from "@/lib/server/env";

const mock = vi.hoisted(() => ({ userId: "", cookie: "" }));
beforeEach(async () => {
  mock.userId = crypto.randomUUID();
  await createAccountUser(getEnv(), mock.userId, "device");
  mock.cookie = (await sessionCookie(mock.userId, getEnv())).split(";")[0]!;
});

const client = () => caseClient(mock.userId);
const request = (body: unknown) => new Request("https://case.test/api/letters/delivery", {
  method: "POST", headers: { cookie: mock.cookie }, body: JSON.stringify(body),
});
const post = (documentId: string, delivery: unknown) => POST(request({ documentId, delivery }));
const signed = { kind: "signed", date: "2026-11-16" };
const evidence: TaxDeadlineEvidence = { period: { amount: 14, unit: "days" }, from: "delivery",
  fixedDate: null, quote: "w terminie 14 dni od doręczenia", delivery: null };

async function letter(id: string, rule = evidence, family = "tax") {
  await client().create("documents", { id, kind: "letter", source: "email", title: "Office request",
    extractedFields: { authorityFamily: family, dateOnLetter: "2026-11-10" },
    ...(family === "tax" ? { taxEvidence: { deadline: rule, asks: [], requestedDocumentIds: [] } }
      : { deadlineEvidence: rule }) });
}

it("reuses the linked deadline across concurrent receipts and corrections, preserving other case work", async () => {
  await letter("pit");
  await letter("another");
  const c = client();
  for (const [id, letterId, title, origin] of [
    ["check", "pit", taxConfirmation, "email"], ["elsewhere", "another", taxConfirmation, "email"],
    ["request", "pit", "Provide the PIT return", "email"], ["personal", "pit", taxConfirmation, "user"],
  ]) await c.create("tasks", { id, letterId, title, origin });
  const receipts = await Promise.all([post("pit", signed), post("pit", signed)]);
  expect(receipts.map((r) => r.status)).toEqual([200, 200]);
  const { deadline } = await receipts[0].json();
  expect(await receipts[1].json()).toEqual({ deadline });
  expect(deadline).toMatchObject({ startDate: "2026-11-16", dueDate: "2026-11-30",
    citations: expect.arrayContaining([{ label: expect.any(String), url: expect.any(String), quote: expect.any(String) }]),
  });
  await c.patch("deadlines", deadline.id, { status: "done", title: "PIT response" });
  const delivery = { kind: "electronic_unopened", arrivalDate: "2026-12-04", channel: "e_urzad_skarbowy" };
  const corrected = await (await post("pit", delivery)).json();
  expect(corrected.deadline).toMatchObject({ id: deadline.id, startDate: "2026-12-18", dueDate: "2027-01-04" });
  const snap = await c.snapshot();
  expect(snap.deadlines).toEqual([expect.objectContaining({ id: deadline.id, triggeredBy: "pit", engine: "ordynacja",
    status: "done", title: "PIT response", dueDate: "2027-01-04", computation: {
      rule: corrected.deadline.rule, steps: corrected.deadline.steps, legalRefUrl: corrected.deadline.citations[0].url,
    } })]);
  expect(snap.documents.find((d) => d.id === "pit")?.taxEvidence?.deadline.delivery).toEqual(delivery);
  expect(snap.tasks.filter((t) => t.status !== "open")).toEqual([
    expect.objectContaining({ id: "check", status: "done", dueDeadlineId: deadline.id }),
  ]);
});

it.each([
  [{ kind: "delivered", date: signed.date }, signed.date],
  [{ kind: "notice", firstNoticeDate: "2026-11-02" }, signed.date],
  [{ kind: "electronic", date: signed.date }, signed.date],
  [signed, signed.date],
  [{ kind: "picked_up", date: signed.date }, signed.date],
  [{ kind: "not_collected", firstNoticeDate: "2026-11-02" }, signed.date],
  [{ kind: "electronic_opened", date: signed.date, channel: "e_doreczenia" }, signed.date],
  [{ kind: "electronic_unopened", arrivalDate: "2026-11-01" }, signed.date],
])("accepts the Look receipt %j for a residence letter", async (delivery, startDate) => {
  await letter("res", evidence, "residence");
  const res = await post("res", delivery);
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ deadline: { startDate, dueDate: "2026-11-30",
    rule: expect.stringContaining("KPA") } });
});

it.each(["tax", "residence"])("uses the printed start and fixed date on %s letters", async (family) => {
  await letter("dated", { ...evidence, from: "letter_date", period: { unit: "months", amount: 1 } }, family);
  expect(await (await post("dated", signed)).json()).toMatchObject({
    deadline: { startDate: "2026-11-10", dueDate: "2026-12-10" },
  });
  await letter("fixed", { ...evidence, from: null, period: null, fixedDate: "2026-12-05" }, family);
  expect(await (await post("fixed", signed)).json()).toMatchObject({
    deadline: { startDate: "2026-12-05", dueDate: "2026-12-05" },
  });
});

it("rejects invalid receipts, source IDs and missing rules before any write", async () => {
  await letter("res", evidence, "residence");
  await letter("ambiguous", { ...evidence, from: null });
  await client().create("documents", { id: "old", title: "Old letter", kind: "letter" });
  await client().create("documents", { id: "reply", title: "Reply", kind: "letter", extractedFields: { draft: "Treść" } });
  await caseClient(crypto.randomUUID()).create("documents", { id: "private", title: "Other case", kind: "letter" });
  const before = await client().snapshot();
  for (const [id, delivery, status, code] of [
    ["old", signed, 400, "no_deadline_rule"], ["ambiguous", signed, 400, "no_deadline_rule"],
    ["reply", signed, 404, "letter_not_found"], ["private", signed, 404, "letter_not_found"],
    ["res", { kind: "notice", firstNoticeDate: "2026-02-30" }, 400, "invalid_delivery"],
    ["res", { kind: "electronic_unopened", sentDate: "2026-11-01" }, 400, "invalid_delivery"],
    ["res", { kind: "electronic_unopened", arrivalDate: signed.date, channel: "e_urzad_skarbowy" }, 400, "invalid_delivery"],
    ["res", undefined, 400, "invalid_delivery"],
  ] as const) {
    const response = await post(id, delivery);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code, error: expect.any(String) });
  }
  const malformed = await POST(new Request("https://case.test", { method: "POST", headers: { cookie: mock.cookie }, body: "{" }));
  expect(malformed.status).toBe(400);
  expect(await malformed.json()).toEqual({ code: "invalid_delivery", error: expect.any(String) });
  expect(await client().snapshot()).toEqual(before);
});

it("reads the asks on older emails and leaves a placeholder only when no office ask is recorded", async () => {
  for (const [id, asks, expected] of [
    ["known", `Kopia PIT-37; ${taxConfirmation}; Wyjaśnienia`, "1. Kopia PIT-37"],
    ["unknown", taxConfirmation, "1. [wykaz załączników]"],
  ]) {
    await client().create("documents", { id, kind: "letter", source: "email", title: "Letter: Reply to the tax office",
      taxEvidence: { asks: [], deadline: evidence, requestedDocumentIds: [] },
      extractedFields: { asks, authorityFamily: "tax", letterType: "tax_explanations" } });
    const output = await (await draft(request({ documentId: id }))).json();
    expect(output.letterTitle).toBe("Tax office: request for explanations (wezwanie do złożenia wyjaśnień)");
    expect(output.drafts[0].body).toContain(expected);
    expect(output.drafts[0].body).not.toContain(taxConfirmation);
    if (id === "known") {
      const [body, attachments] = output.drafts[0].body.split("Załączniki:");
      expect(body).toContain("Wyjaśnienia");
      expect(attachments).not.toContain("Wyjaśnienia");
    }
  }
});

it.each([
  ["Mazowiecki Urząd Wojewódzki", "kpa", "deadlineEvidence", "deadlineQuote"],
  ["Urząd Skarbowy", "ordynacja", "taxEvidence", "text"],
])("recovers and saves a printed delivery period on a legacy letter from %s", async (office, engine, key, field) => {
  const quote = "Prosimy o przesłanie odpisu w terminie 14\n dni od   dnia doręczenia.";
  await client().create("documents", { id: "legacy", kind: "letter", title: "Request for a certificate",
    extractedFields: { office, requested: "Marriage certificate", deadlineQuote: "Termin jak w piśmie.", [field]: quote } });
  const response = await post("legacy", signed);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ deadline: { startDate: signed.date, dueDate: "2026-11-30" } });
  const snap = await client().snapshot();
  const rule = { period: { amount: 14, unit: "days" }, from: "delivery", quote, delivery: signed };
  expect(snap.documents[0]).toMatchObject(key === "taxEvidence" ? { taxEvidence: { deadline: rule } } : { [key]: rule });
  expect(snap.deadlines).toEqual([expect.objectContaining({ title: `Send marriage certificate to ${office}`, engine })]);
  await client().patch("documents", "legacy", { extractedFields: { office } });
  expect(await (await post("legacy", { ...signed, date: "2026-11-17" })).json()).toMatchObject({
    deadline: { dueDate: "2026-12-01" },
  });
});

it.each(["w terminie 14 dni", "w terminie nie krótszym niż 14 dni od dnia doręczenia",
  "w terminie 7 dni od doręczenia lub w terminie 14 dni od doręczenia",
  "You do not need to reply within 14 days of receipt.", "at least 14 days from receipt",
  "7–14 dni od dnia doręczenia", "7 or 14 days from delivery", "10001 days from delivery",
  "Within 7 days of receipt or within 14 days of signing.", "within one hundred twenty one days of receipt",
  "within twenty-ten days of receipt", "w terminie sto dwadzieścia trzy dni od dnia doręczenia"])(
  "leaves an ambiguous original clause uncounted: %s", async (deadlineQuote) => {
    await client().create("documents", { id: "legacy", kind: "letter", title: "Wezwanie",
      extractedFields: { deadlineQuote } });
    const before = await client().snapshot();
    const response = await post("legacy", signed);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "no_deadline_rule" });
    expect(await client().snapshot()).toEqual(before);
  },
);

it.each([
  ["within twenty one days of receipt", 21, "2026-12-07"],
  ["within twenty-one days of receipt", 21, "2026-12-07"],
  ["W terminie dwadzieścia trzy dni od dnia doręczenia", 23, "2026-12-09"],
] as const)("counts the complete written delivery period in %s", async (deadlineQuote, amount, dueDate) => {
  await client().create("documents", { id: "written", kind: "letter", title: "Wezwanie",
    extractedFields: { deadlineQuote } });
  const response = await post("written", signed);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ deadline: { dueDate } });
  const { documents } = await client().snapshot();
  expect(documents[0].deadlineEvidence?.period).toEqual({ amount, unit: "days" });
});
