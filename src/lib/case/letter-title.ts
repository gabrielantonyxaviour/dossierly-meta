import type { AuthorityFamily, TAX_LETTER_KINDS } from "../legal/authority";

const taxTitles: Record<typeof TAX_LETTER_KINDS[number], string> = {
  tax_explanations: "request for explanations (wezwanie do złożenia wyjaśnień)",
  tax_documents: "request for documents (wezwanie do przedłożenia dokumentów)",
  tax_return_correction: "request to correct a tax return (wezwanie do korekty zeznania)",
  tax_proceedings_opened: "notice opening tax proceedings (postanowienie o wszczęciu postępowania podatkowego)",
  tax_assessment: "tax assessment (decyzja wymiarowa)",
  tax_checking_activities: "notice of verification activities (informacja o czynnościach sprawdzających)",
  tax_audit: "tax audit (kontrola podatkowa)",
};

export function incomingTitle(source: {
  subject: string; authorityFamily?: AuthorityFamily; letterType?: keyof typeof taxTitles | "other"; category?: string;
}) {
  if (source.authorityFamily === "tax" && source.letterType && source.letterType !== "other") {
    return `Tax office: ${taxTitles[source.letterType]}`;
  }
  if ((source.authorityFamily ?? "residence") === "residence") {
    if (source.category === "appointment") return "Office appointment (wizyta w urzędzie)";
    if (source.category === "decision") return "Residence decision (decyzja)";
    if (source.category === "summons" || /wezwani|summons|braków/i.test(source.subject)) {
      return "Summons to complete documents (wezwanie)";
    }
  }
  return source.subject.replace(/^(?:(?:fw|fwd):\s*)+/i, "").trim().slice(0, 200) || "Office letter";
}

const shorten = (s: string, length: number) =>
  s.length <= length ? s : `${s.slice(0, length - 1).trimEnd()}…`;

/** The first request identifies the work. Keep the sender visible even when either field is long. */
export function letterDeadlineTitle(source: { subject: string; ask?: string; sender?: string | null }) {
  const ask = source.ask?.trim().replace(/[.;:]+$/, "");
  const sender = source.sender?.trim().replace(/^"?(.+?)"?\s+<[^<>]+@[^<>]+>$/, "$1");
  const transfer = /^(?:please )?(?:send|submit|provide|supply|enclose|attach)\s+/i;
  const document = /\b(?:certificates?|agreements?|cop(?:y|ies)|translations?|documents?|receipts?|passports?|returns?|statements?)\b/i;
  const action = /^(?:sign|explain|correct|amend|review|attend|bring|appear|complete|collect|give|show|obtain|pay|confirm)\b/i;
  const isTransfer = !!ask && (transfer.test(ask) || (!action.test(ask) && document.test(ask)));
  let what = ask || incomingTitle({ subject: source.subject }).replace(/\s+\([^()]+\)$/, "");
  if (isTransfer && ask) {
    const object = ask.replace(transfer, "").replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
    what = `Send ${object}`;
  }
  if (!sender) return shorten(what, 79);
  const join = isTransfer ? " to " : " — ";
  const room = 79 - join.length;
  const who = shorten(sender, room - Math.min(what.length, 33));
  return `${shorten(what, room - who.length)}${join}${who}`;
}
