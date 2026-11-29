/**
 * Deterministic cover letter ("pismo przewodnie") for documents sent to a tax office.
 * No model, no network. Purely procedural: it lists what is enclosed and nothing else — no position
 * on the matter, no admissions, no statement about property regime or corrections.
 */
import { parseIsoDate } from "../calendar";
import { coverInputSchema, type CoverInput } from "./reply-types";
import { SEND_STEPS, type Channel } from "./send-steps";

export { SEND_STEPS };
export type { Channel };

export type { CoverInput, Enclosure } from "./reply-types";
export interface LetterText { pl: string; en: string; subject: string }

function formatPl(iso: string | null, fallback: string): string {
  if (!iso) return fallback;
  parseIsoDate(iso);
  return iso.split("-").reverse().join(".");
}

/** Polish titles of the standard document types (CaseDocument.docType). */
export const ENCLOSURE_PL: Record<string, string> = {
  marriage_certificate: "Odpis aktu małżeństwa wraz z apostille",
  sworn_translation: "Tłumaczenie przysięgłe aktu małżeństwa na język polski",
  citizenship_proof: "Kopie paszportów (dowód obywatelstwa) obojga małżonków",
  property_agreement: "Umowa majątkowa małżeńska / akt notarialny",
  pit_returns: "Kopie zeznań PIT i UPO",
};

export function enclosureTitlePl(docType: string | null | undefined, fallback: string): string {
  return (docType && ENCLOSURE_PL[docType]) || fallback;
}

const PH = {
  office: "[nazwa urzędu skarbowego]", ref: "[znak sprawy]", date: "[data pisma]",
  city: "[miejscowość]", name: "[imię i nazwisko]", address: "[adres]",
};

function officeLine(office: string | null): string {
  const o = office?.trim();
  if (!o) return `Naczelnik ${PH.office}`;
  return o; // Preserve the actual addressee: an IAS letter need not be addressed to a Naczelnik.
}
function yearsPl(years: number[]): string {
  const ys = [...new Set(years)].sort((a, b) => a - b);
  if (!ys.length) return "";
  return ys.length === 1 ? `rok podatkowy ${ys[0]}` : `lata podatkowe ${ys.join(", ")}`;
}
function yearsEn(years: number[]): string {
  const ys = [...new Set(years)].sort((a, b) => a - b);
  if (!ys.length) return "";
  return ys.length === 1 ? `tax year ${ys[0]}` : `tax years ${ys.join(", ")}`;
}
function pagesPl(n: number | null | undefined): string {
  return n && n > 0 ? ` (${n} s.)` : "";
}
function pagesEn(n: number | null | undefined): string {
  return n && n > 0 ? ` (${n} ${n === 1 ? "page" : "pages"})` : "";
}

export function buildCoverLetter(raw: CoverInput): LetterText {
  const input = coverInputSchema.parse(raw);
  const names = input.names.map((n) => n.trim()).filter(Boolean).slice(0, 2);
  const nameList = names.length ? names : [PH.name];
  const two = nameList.length === 2;
  const ref = input.caseReference?.trim() || PH.ref;
  const letterDate = formatPl(input.letterDate, PH.date);
  const today = formatPl(input.today, "[data]");
  const city = input.city.trim() || PH.city;
  const address = input.address.trim() || PH.address;
  const typePl = input.letterTypePl?.trim();
  const yPl = yearsPl(input.years);
  const yEn = yearsEn(input.years);
  const signed = input.channel === "post" || input.channel === "in_person";
  const subject = input.replyToRequest
    ? `Odpowiedź na wezwanie, znak sprawy ${ref}` : `Pismo przewodnie, znak sprawy ${ref}`;

  const sender = [...nameList, address];
  const actions = input.actions ?? [];
  const showEnclosures = input.enclosures.length > 0 || !actions.length;
  const verb = two ? "przekazujemy" : "przekazuję";
  const responsePl = actions.length ? `${two ? "odpowiadamy" : "odpowiadam"} na wezwanie.`
    : `${verb} w załączeniu następujące dokumenty:`;
  const lead = input.replyToRequest
    ? `W odpowiedzi na pismo z dnia ${letterDate} (znak sprawy: ${ref}) ${responsePl}`
    : `${two ? "Przekazujemy" : "Przekazuję"} w załączeniu następujące dokumenty w sprawie o znaku ${ref}:`;
  const sigPl = nameList.map((n) => (signed ? `…………………………………\n${n}` : n)).join("\n\n");
  const encPl = input.enclosures.length
    ? input.enclosures.map((e, i) => `${i + 1}. ${e.titlePl?.trim() || e.title}${pagesPl(e.pages)}`)
    : [`1. [wykaz załączników]`];

  const pl = [
    sender.join("\n"),
    "",
    `${city}, ${today}`,
    "",
    officeLine(input.office),
    "",
    `Dotyczy: ${typePl ? `${typePl} ` : "pisma "}z dnia ${letterDate}, znak sprawy: ${ref}${yPl ? `, za ${yPl}` : ""}`,
    "",
    input.replyToRequest ? "ODPOWIEDŹ NA WEZWANIE" : "PISMO PRZEWODNIE",
    "",
    lead,
    "",
    ...actions.flatMap((ask) => [`Treść wezwania: ${ask}`, "[treść odpowiedzi]", ""]),
    ...(showEnclosures ? ["Załączniki:", ...encPl] : []),
    "",
    "Z poważaniem,",
    "",
    sigPl,
  ].join("\n");

  const officeEn = input.office?.trim() ? input.office.trim().replace(/^naczelnik\s+/i, "") : PH.office;
  const responseEn = actions.length ? `${two ? "we respond" : "I respond"} to the request.`
    : `${two ? "we are sending" : "I am sending"} the following documents enclosed:`;
  const leadEn = input.replyToRequest
    ? `In reply to the letter dated ${letterDate} (case reference: ${ref}), ${responseEn}`
    : `${two ? "We are" : "I am"} sending the following documents enclosed, regarding case reference ${ref}:`;
  const encEn = input.enclosures.length
    ? input.enclosures.map((e, i) => `${i + 1}. ${e.title}${pagesEn(e.pages)}`)
    : ["1. [list of enclosures]"];
  const en = [
    sender.join("\n"),
    "",
    `${city}, ${today}`,
    "",
    officeEn,
    "",
    `Re: ${typePl ? `${typePl}, ` : "letter "}dated ${letterDate}, case reference: ${ref}${yEn ? `, ${yEn}` : ""}`,
    "",
    input.replyToRequest ? "REPLY TO THE OFFICE'S REQUEST" : "COVER LETTER",
    "",
    leadEn,
    "",
    ...actions.flatMap((ask) => [`Request in the letter: ${ask}`, "[response]", ""]),
    ...(showEnclosures ? ["Enclosures:", ...encEn] : []),
    "",
    "Yours faithfully,",
    "",
    nameList.join("\n\n"),
  ].join("\n");

  return { pl, en, subject };
}

export const COVER_ENGLISH_TITLE = "English translation (for your understanding — send the Polish pages)";
