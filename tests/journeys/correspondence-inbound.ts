import { expect } from "vitest";
import { GET as address } from "@/app/api/inbound/address/route";
import { handleInbound } from "@/lib/inbound/handle";
import { draftReply } from "./correspondence-fixtures";
import { inputText, jsonBlocks, withClaude } from "./correspondence-model";
import { json, type JourneySession } from "./session";

const quote = "Dokument należy przedłożyć do dnia 8 stycznia 2027 r.";
const sender = "Małopolski Urząd Wojewódzki";
const subject = "Wezwanie do przedstawienia potwierdzenia opłaty";
const extraction = {
  relevant: true, authorityFamily: "residence", category: "summons", sender, summary: "The office requests the stamp-duty receipt.",
  documents: [{ title: "Stamp-duty receipt", kind: "other", status: "requested" }],
  deadline: {
    title: "Send the stamp-duty receipt", statedDate: "2027-01-08", quote, legalBasis: "art. 50 § 1 KPA",
  },
};

export async function forwardLetter(session: JourneySession) {
  const { address: to } = await json<{ address: string }>(await address(session.req("/api/inbound/address")));
  const mime = [
    `From: ${session.email}`, `To: ${to}`, `Subject: Fwd: ${subject}`,
    "Message-ID: <oplata-1223@poczta.example.test>", "Date: Wed, 23 Dec 2026 11:30:00 +0100",
    "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "",
    "Przekazuję pismo urzędu dotyczące mojej sprawy.", "", "---------- Przekazana wiadomość ----------",
    `Od: ${sender} <wsc@urzad.example.test>`, "Data: 22 grudnia 2026 r.", `Temat: ${subject}`, "",
    "Wydział Spraw Cudzoziemców", "Kraków, 22 grudnia 2026 r.", "WEZWANIE",
    "Na podstawie art. 50 § 1 KPA proszę o przedłożenie potwierdzenia dokonania opłaty skarbowej",
    "za wydanie zezwolenia na pobyt czasowy.", quote, "Z upoważnienia wojewody — inspektor",
  ].join("\r\n");
  const message = () => ({
    to, from: session.email, raw: new Response(mime).body!, rawSize: Buffer.byteLength(mime),
    setReject: () => { throw new Error("Forwarding address rejected a valid letter"); },
  });
  await withClaude((call) => {
    if (call.system.includes("You read one email")) {
      expect(inputText(call)).toContain(quote);
      return jsonBlocks(extraction);
    }
    if (call.system.includes("ready-to-send drafts")) {
      expect(inputText(call)).toContain(subject);
      return jsonBlocks(draftReply("potwierdzenie dokonania opłaty skarbowej", "Stamp-duty receipt", sender));
    }
    expect(call.system).toContain("case strategist");
    return jsonBlocks({
      summary: "The office has requested proof of payment.", plan: [], risks: [], inconsistencies: [], questions: [],
    });
  }, async () => {
    expect(await handleInbound(session.env, message())).toEqual({ status: "processed" });
    expect(await handleInbound(session.env, message())).toEqual({ status: "duplicate" });
  });
  const snap = await session.snapshot();
  const letters = snap.documents.filter((d) => d.source === "email" && d.kind === "letter"
    && d.extractedFields.authorityFamily === "residence");
  expect(letters).toHaveLength(1);
  const doc = letters[0];
  expect(doc.extractedFields).toMatchObject({ deadlineQuote: quote, fromEmail: expect.stringContaining(subject) });
  const deadline = snap.deadlines.find((d) => d.triggeredBy === doc.id);
  if (!deadline) throw new Error("Forwarded letter did not create a linked deadline");
  expect(deadline.dueDate).toBe("2027-01-08");
  expect(snap.documents.find((d) => d.extractedFields.triggeredBy === doc.id)).toMatchObject({
    source: "agent", extractedFields: { language: "pl", draft: expect.stringContaining("opłaty skarbowej") },
  });
  expect(snap.events.find((e) => e.type === "email_received" && e.refs.includes(doc.id))?.refs).toContain(deadline.id);
  return { documentId: doc.id, deadlineId: deadline.id };
}
