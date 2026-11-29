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
