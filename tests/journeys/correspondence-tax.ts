import { expect } from "vitest";
import { PATCH as saveFacts } from "@/app/api/case/facts/route";
import { GET as address } from "@/app/api/inbound/address/route";
import { GET as pack } from "@/app/api/letters/adviser-pack/route";
import { POST as draft } from "@/app/api/letters/draft/route";
import { handleInbound } from "@/lib/inbound/handle";
import { currentStage, openLetterDeadline } from "@/lib/residence/stage";
import { inputText, jsonBlocks, withClaude } from "./correspondence-model";
import { json, type JourneySession } from "./session";

const office = "Pierwszy Urząd Skarbowy w Krakowie";
const taxReference = "US-KR.4102.318.2026";
const subject = "Wezwanie do złożenia wyjaśnień — wspólne rozliczenie PIT za 2023 r.";
const quote = "Proszę złożyć wyjaśnienia w terminie 14 dni od doręczenia wezwania.";
const delivery = { kind: "not_collected", firstNoticeDate: "2026-12-04" };

export async function jointPitLetter(s: JourneySession) {
  const residenceOffice = "Małopolski Urząd Wojewódzki";
  await json(await saveFacts(s.req("/api/case/facts", "PATCH", {
    office: { value: residenceOffice, source: { type: "user", ref: null }, confirmedByUser: true },
  })));
  const before = await s.snapshot();
  expect(before.facts.caseNumber?.value).toBeTruthy();
  expect(before.facts.office?.value).toBe(residenceOffice);
  expect(currentStage(before)).toBe("waiting");

  const { address: to } = await json<{ address: string }>(await address(s.req("/api/inbound/address")));
  const mime = [
    `From: ${s.email}`, `To: ${to}`, "Subject: Fwd: PIT 2023", "Message-ID: <pit-2023@poczta.example.test>",
    "Date: Wed, 23 Dec 2026 11:30:00 +0100", "Content-Type: text/plain; charset=utf-8", "",
    "Pierwsze awizo: 4 grudnia 2026 r. Przesyłki nie odebrano.", office, taxReference, subject, quote,
  ].join("\r\n");
  await withClaude((call) => {
    if (call.system.includes("You read one email")) {
      for (const text of [office, subject, quote, "4 grudnia"]) expect(inputText(call)).toContain(text);
      return jsonBlocks({
        relevant: true, category: "summons", sender: office, authorityFamily: "tax", letterType: "tax_explanations",
        summary: "The office requests explanations about the joint PIT return for 2023.",
        facts: { office, caseNumber: taxReference }, delivery,
        deadline: { title: "Explain joint PIT for 2023", days: 14, from: "delivery", quote,
          legalBasis: "Ordynacja podatkowa" },
      });
    }
    expect(call.system).toContain("case strategist");
    return jsonBlocks({ summary: "Joint PIT inquiry received.", plan: [], risks: [], inconsistencies: [], questions: [] });
  }, async () => {
    expect(await handleInbound(s.env, {
      to, from: s.email, raw: new Response(mime).body!, rawSize: Buffer.byteLength(mime),
      setReject: () => { throw new Error("Tax letter rejected"); },
    })).toEqual({ status: "processed" });
  });

  const snap = await s.snapshot();
  expect(snap.facts).toEqual(before.facts);
  expect(snap.profile.residenceStage).toBe(before.profile.residenceStage);
  expect(currentStage(snap)).toBe("waiting");
  expect(openLetterDeadline(snap)).toBeNull();
  const letters = snap.documents.filter((d) => d.source === "email" && d.kind === "letter");
  expect(letters).toHaveLength(1);
  const [letter] = letters;
  expect(letter.extractedFields).toMatchObject({ office, caseNumber: taxReference, letterType: "tax_explanations" });
  const deadline = snap.deadlines.find((d) => d.triggeredBy === letter.id);
  if (!deadline) throw new Error("Missing joint PIT deadline");
  expect(deadline).toMatchObject({
    engine: "ordynacja", dueDate: "2027-01-04", computation: { rule: expect.stringContaining("Ordynacja") },
  });

  const reply = await json<{ sendSteps: string[] }>(await draft(s.req("/api/letters/draft", "POST", {
    documentId: letter.id,
  })));
  expect(reply).toMatchObject({ authority: "tax", drafts: [{ to: office, language: "pl",
    body: expect.stringContaining(taxReference) }] });
  for (const channel of ["Poczta Polska", "e-Urząd Skarbowy", "e-Doręczenia"]) {
    expect(reply.sendSteps.join(" ")).toContain(channel);
  }
  const saved = (await s.snapshot()).documents.filter((d) => d.extractedFields.triggeredBy === letter.id);
  expect(saved).toHaveLength(1);
  expect(saved[0].extractedFields).toMatchObject({ to: office, draft: expect.stringContaining(taxReference) });
  const adviser = await json(await pack(s.req(`/api/letters/adviser-pack?documentId=${letter.id}`)));
  expect(adviser).toMatchObject({ summary: expect.stringContaining("2027-01-04"), data: { letters: [{
    id: letter.id, office, caseReference: taxReference, deadline: { delivery, quote },
    calculation: { deliveryDate: "2026-12-18", dueDate: "2027-01-04" },
  }] } });
  return deadline.id;
}
