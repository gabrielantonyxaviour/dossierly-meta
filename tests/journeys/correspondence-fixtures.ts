import { readFileSync } from "node:fs";
import { expect } from "vitest";
import type { RawRead } from "@/lib/look/read";
import { inputText, jsonBlocks, type MessagesCall } from "./correspondence-model";

export type LetterKind = "formal" | "evidence" | "visit";
export const summons = {
  formal: {
    date: "2026-12-02", title: "Summons to complete the application",
    quote: "Brak należy usunąć w terminie 7 dni od dnia doręczenia niniejszego wezwania.",
    days: 7, ask: "Provide a current photograph", local: "aktualną fotografię wnioskodawcy",
    basis: "art. 64 § 2 Kodeksu postępowania administracyjnego", enclosed: "aktualną fotografię",
  },
  evidence: {
    date: "2026-12-08", title: "Request for evidence of insurance",
    quote: "Dokument należy złożyć w terminie 14 dni od dnia doręczenia niniejszego wezwania.",
    days: 14, ask: "Provide proof of health insurance", local: "dokument potwierdzający objęcie ubezpieczeniem zdrowotnym",
    basis: "art. 106f ust. 1 ustawy o cudzoziemcach", enclosed: "potwierdzenie ubezpieczenia zdrowotnego",
  },
  visit: {
    date: "2026-12-03", title: "Fingerprint appointment",
    quote: "Termin wizyty: 12 stycznia 2027 r., godz. 10:30.",
    days: null, ask: "Bring the original passport", local: "ważny dokument podróży",
    basis: null, enclosed: "",
  },
} as const;

export function imageRequest(kind: LetterKind) {
  const data = readFileSync(new URL(`./letters/${kind}.png`, import.meta.url)).toString("base64");
  return { image: `data:image/png;base64,${data}`, width: 1000, height: 800, hint: "letter" };
}

export function draftReply(enclosed: string, title: string, office: string) {
  return {
    letterTitle: title, institution: null, reply: {
      language: "pl", to: office, subject: "Odpowiedź na wezwanie",
      body: `W odpowiedzi na wezwanie przekazuję w załączeniu ${enclosed}. ` +
        "Proszę o dołączenie dokumentu do akt sprawy. Z poważaniem.",
    },
  };
}

export function lookReply(kind: LetterKind, call: MessagesCall) {
  const f = summons[kind];
  expect(call.messages.some(({ content }) =>
    Array.isArray(content) && content.some((part) => part.type === "image"),
  )).toBe(true);
  if (call.system.includes("Transcribe the document line by line")) {
    return jsonBlocks({ lines: [
      { n: 1, text: f.quote, bbox: { x_min: 60, y_min: 520, x_max: 920, y_max: 562 } },
    ] });
  }
  expect(call.system).toContain("You read one photo");
  expect(inputText(call)).toContain("1000x800");
  return jsonBlocks({
    kind: "letter", authorityFamily: "residence", readable: true, title: f.title, summary: f.ask, actions: [f.ask],
    items: [{ role: kind === "visit" ? "date" : "deadline", text: f.quote, label: f.title, meaning: f.ask }],
    facts: {}, uncertain: [], letter: {
      dateOnLetter: f.date, asks: [f.ask], asksLocal: [f.local], legalBasis: f.basis,
      deadlineRule: { amount: f.days, unit: f.days ? "days" : null, from: f.days ? "delivery" : null, quote: f.quote },
      appointment: kind === "visit" ? {
        date: "2027-01-12", time: "10:30", place: "Wydział Spraw Cudzoziemców, sala 12", purpose: "Fingerprints",
      } : null,
    },
  } satisfies RawRead);
}
