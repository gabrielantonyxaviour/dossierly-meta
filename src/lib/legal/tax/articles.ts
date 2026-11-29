/* Verbatim paragraph extracts imported from Duly's docs/legal/deadline-rules.md (18 Nov 2026).
 * They are extracts, not whole articles. No fresh verification is claimed: ISAP requires a human check
 * and the 2026 ELI endpoints returned no readable text in this port. See docs/tax-deadline-engine.md.
 */
export const TAX_SOURCE_URL =
  "https://isap.sejm.gov.pl/isap.nsf/download.xsp/WDU19971370926/U/D19970926Lj.pdf";

const paragraphs = {
  "12.1": "Jeżeli początkiem terminu określonego w dniach jest pewne zdarzenie, przy obliczaniu tego terminu " +
    "nie uwzględnia się dnia, w którym zdarzenie nastąpiło. Upływ ostatniego z wyznaczonej liczby dni " +
    "uważa się za koniec terminu.",
  "12.2": "Terminy określone w tygodniach kończą się z upływem tego dnia w ostatnim tygodniu, " +
    "który odpowiada początkowemu dniowi terminu.",
  "12.3": "Terminy określone w miesiącach kończą się z upływem tego dnia w ostatnim miesiącu, który odpowiada " +
    "początkowemu dniowi terminu, a gdyby takiego dnia w ostatnim miesiącu nie było – w ostatnim dniu tego miesiąca.",
  "12.5": "Jeżeli ostatni dzień terminu do wykonania czynności przypada na sobotę lub dzień ustawowo wolny " +
    "od pracy, za ostatni dzień terminu uważa się następny dzień po dniu lub dniach wolnych od pracy, " +
    "chyba że ustawy podatkowe stanowią inaczej.",
  "150.4": "W przypadku niepodjęcia pisma, doręczenie uważa się za dokonane z upływem ostatniego dnia okresu, " +
    "o którym mowa w § 1",
  "162.2": "Podanie o przywrócenie terminu należy wnieść w ciągu 7 dni od dnia ustania przyczyny uchybienia " +
    "terminowi. Jednocześnie z wniesieniem podania należy dopełnić czynności, dla której był określony termin.",
} as const;

export type TaxParagraph = keyof typeof paragraphs;
export const TAX_ARTICLES = Object.fromEntries(Object.entries(paragraphs).map(([id, textPl]) => [id, {
  textPl,
  sourceUrl: TAX_SOURCE_URL,
  sourceNote: "Duly legal-rule snapshot: Dz.U. 2026 poz. 622, amended by poz. 846; not reverified in this port.",
  verified: false,
}]));

export function taxCitation(id: TaxParagraph) {
  const [article, paragraph] = id.split(".");
  return { label: `Ordynacja podatkowa art. ${article} §${paragraph}`,
    url: TAX_SOURCE_URL, quote: paragraphs[id] };
}

/** §6 is explanatory text, not a verbatim quote: Duly's source contains omissions ([...]). */
export const POSTING_STEPS = [
  "Ordynacja podatkowa art. 12 §6: a reply posted before the deadline ends at Poczta Polska, " +
  "a universal-service postal operator in another EU country, or a Polish consulate counts as on time.",
  "A private courier does not receive this posting protection. Post from outside the EU " +
  "(for example India) counts only when received by Poczta Polska before the deadline ends (art. 12 §6).",
  "For e-Doręczenia, the sender must receive the proof of receipt before the deadline ends; " +
  "for other online routes, including e-Urząd Skarbowy, keep the time-stamped receipt (art. 12 §6).",
];
export const POSTING_RULE = POSTING_STEPS.join(" ");

export const RESTORATION_FACT = "Under art. 162, restoration of a missed procedural term requires " +
  "showing that the delay was without the person's fault. The request must be filed within 7 days " +
  "after the cause of missing it ceased, together with the missed action. This is a procedural fact, " +
  "not a recommendation or legal or tax advice.";
