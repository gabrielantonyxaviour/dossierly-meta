import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as address } from "@/app/api/inbound/address/route";
import { POST as confirm } from "@/app/api/letters/delivery/route";
import { POST as draft } from "@/app/api/letters/draft/route";
import { handleInbound } from "@/lib/inbound/handle";
import type { CitedDeadline } from "@/lib/look/types";
import { inputText, jsonBlocks, withClaude } from "../journeys/correspondence-model";
import { journeyEnvironment, json } from "../journeys/session";

let local: ReturnType<typeof journeyEnvironment>;
beforeEach(() => { local = journeyEnvironment(); });
afterEach(() => {
  try { local.assertOffline(); }
  finally { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); }
});

it.each(["tax", "residence"])("confirms electronic service after forwarding a %s letter without a scan", async family => {
  const tax = family === "tax";
  const session = await local.signup("alina.nowak@example.test");
  const { req, email } = session;
  const { address: to } = await json<{ address: string }>(await address(req("/api/inbound/address")));
  const office = tax ? "Pierwszy Urząd Skarbowy w Krakowie" : "Małopolski Urząd Wojewódzki";
  const subject = tax ? "Wezwanie do złożenia wyjaśnień – PIT-37 za 2023 r." : "Wezwanie do uzupełnienia dokumentów";
  const quote = "W terminie 14 dni od doręczenia.";
  const asksLocal = ["Pisemne wyjaśnienia", "Kopia zaświadczenia"];
  const legalBasis = tax ? "Ordynacja podatkowa" : "art. 64 § 2 KPA";
  const mime = [`From: ${email}`, `To: ${to}`, "Subject: Fwd: Wezwanie", "Message-ID: <wezwanie@example.test>",
    "Content-Type: text/plain; charset=utf-8", "", office, subject, legalBasis, quote, ...asksLocal].join("\r\n");
  await withClaude(call => {
    if (call.system.includes("You read one email")) {
      for (const text of [office, quote, ...asksLocal]) expect(inputText(call)).toContain(text);
      return jsonBlocks({ relevant: true, authorityFamily: family, category: "summons", sender: office,
        letterType: tax ? "tax_explanations" : "other", facts: { office }, dateOnLetter: "2026-11-02",
        deadline: { title: "Reply to the office", days: 14, from: "delivery", quote, legalBasis },
        delivery: null, asksLocal, documents: [{ title: "Certificate copy", status: "requested", kind: "other" }],
        tasks: [{ title: "Provide written explanations", detail: "" }] });
    }
    if (call.system.includes("ready-to-send drafts")) {
      expect(tax).toBe(false);
      return jsonBlocks({ letterTitle: "Reply to the office", institution: null, reply: {
        to: office, body: "W odpowiedzi na wezwanie przesyłam dokumenty.", subject, language: "pl",
      } });
    }
    expect(call.system).toContain("case strategist");
    return jsonBlocks({ summary: "Office letter received.", plan: [], risks: [], inconsistencies: [], questions: [] });
  }, async () => {
    expect(await handleInbound(session.env, { to, from: email, raw: new Response(mime).body!,
      rawSize: Buffer.byteLength(mime), setReject: () => { throw new Error("Valid letter rejected"); } }))
      .toEqual({ status: "processed" });
  });
  const first = await session.snapshot();
  const sources = first.documents.filter((d) => d.kind === "letter" && d.source === "email");
  expect(sources).toHaveLength(1);
  const [letter] = sources;
  expect(letter.title).toBe(tax ? "Tax office: request for explanations (wezwanie do złożenia wyjaśnień)"
    : "Summons to complete documents (wezwanie)");
  expect(letter.extractedFields).toMatchObject({ office, legalBasis, asks: "Certificate copy; Provide written explanations" });
  expect(first.deadlines).toEqual([]);
  const task = first.tasks.find((t) => t.letterId === letter.id && t.title.startsWith("Confirm"));
  expect(task?.status).toBe("open");
  const delivery = { kind: "electronic_unopened", arrivalDate: "2026-11-02",
    channel: tax ? "e_urzad_skarbowy" : "e_doreczenia" };
  const response = await confirm(req("/api/letters/delivery", "POST", { documentId: letter.id, delivery }));
  const { deadline } = await json<{ deadline: CitedDeadline & { id: string } }>(response);
  expect(deadline).toMatchObject({ startDate: tax ? "2026-11-16" : "2026-11-17",
    dueDate: tax ? "2026-11-30" : "2026-12-01" });
  expect(deadline.steps.join(" ")).toContain(quote.slice(0, -1));
  const saved = await session.snapshot();
  expect(saved.facts).toEqual(first.facts);
  expect(saved.deadlines).toEqual([expect.objectContaining({ id: deadline.id, dueDate: deadline.dueDate,
    triggeredBy: letter.id, title: `Send certificate copy to ${office}`, engine: tax ? "ordynacja" : "kpa" })]);
  expect(saved.tasks.find((t) => t.id === task?.id)?.status).toBe("done");
  expect(saved.tasks.filter((t) => t.id !== task?.id).every((t) => t.status === "open")).toBe(true);
  const savedDraft = saved.documents.find((d) => d.extractedFields.triggeredBy === letter.id);
  expect(savedDraft?.title).toBe(tax ? `Send certificate copy to ${office}` : "Reply to the office");
  if (tax) {
    const list = "Załączniki:\n1. Kopia zaświadczenia";
    expect(savedDraft?.extractedFields.draft.split("Załączniki:")[0]).toContain("Pisemne wyjaśnienia");
    expect(savedDraft?.extractedFields.draft).toContain(list);
    const result = await json(await draft(req("/api/letters/draft", "POST", { documentId: letter.id })));
    expect(result).toMatchObject({ drafts: [{ body: expect.stringContaining(list), language: "pl" }] });
  } else {
    expect(deadline.citations.some((c) => c.label.includes("64"))).toBe(true);
  }
});
