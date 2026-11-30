import type { CaseSnapshot, PermitType } from "@/lib/case/types";
import { ARTICLES } from "@/lib/legal/articles";

/*
 * The Polish text of the "show this" page: what an employer, landlord or bank clerk reads when the person's card has
 * ended while the case runs. Polish only, because the reader is Polish; it states facts the person gave and quotes
 * art. 108 of the Act on Foreigners verbatim. It is not an official document and says so.
 */

const GROUND_PL: Record<PermitType, string> = {
  temporary_residence_work: "pobyt czasowy i pracę",
  temporary_residence_blue_card: "pobyt czasowy w celu wykonywania pracy w zawodzie wymagającym wysokich kwalifikacji (Niebieska Karta UE)",
  temporary_residence_family: "pobyt czasowy w celu połączenia z rodziną",
  temporary_residence_business: "pobyt czasowy w celu prowadzenia działalności gospodarczej",
  temporary_residence_study: "pobyt czasowy w celu podjęcia lub kontynuowania studiów",
  other: "pobyt czasowy",
};

const plDate = (iso: string) =>
  new Intl.DateTimeFormat("pl-PL", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

export interface StayProof {
  heading: string;
  lead: string;
  rows: { label: string; value: string }[];
  lawLabel: string;
  lawQuote: string;
  lawUrl: string;
  proofLine: string;
  workLine: string;
  notOfficial: string;
}

/** null until the person has a filing date: before that there is nothing true to show. */
export function stayProof(c: CaseSnapshot, filedOn: string | null): StayProof | null {
  if (!filedOn) return null;
  const name = c.profile.fullName?.trim() || "—";
  const ground = GROUND_PL[c.profile.permitType ?? "other"];
  const rows = [
    { label: "Imię i nazwisko", value: name },
    { label: "Data złożenia wniosku", value: plDate(filedOn) },
    ...(c.facts.caseNumber?.value ? [{ label: "Znak sprawy", value: c.facts.caseNumber.value }] : []),
    ...(c.facts.office?.value ? [{ label: "Organ", value: c.facts.office.value }] : []),
    ...(c.profile.legalStayUntil ? [{ label: "Ważność dotychczasowego dokumentu", value: plDate(c.profile.legalStayUntil) }] : []),
  ];
  const art = ARTICLES.uoc108;
  return {
    heading: "Informacja o legalnym pobycie w trakcie postępowania",
    lead: `Wniosek o udzielenie zezwolenia na ${ground} został złożony w dniu ${plDate(filedOn)} za pośrednictwem Modułu Obsługi Spraw (MOS), w trakcie legalnego pobytu.`,
    rows,
    lawLabel: "Art. 108 ust. 1 ustawy o cudzoziemcach",
    lawQuote: art.paragraphs["1"] ?? "",
    lawUrl: art.isapUrl ?? art.sourceUrl,
    proofLine: "Złożenie wniosku potwierdza zaświadczenie wojewody wydane w MOS oraz Urzędowe Poświadczenie Odbioru (UPO).",
    workLine: "Prawo do wykonywania pracy wynika z odrębnych przepisów.",
    notOfficial: "To nie jest dokument urzędowy. Informację przygotowano w Dossierly na podstawie danych podanych przez osobę, której dotyczy.",
  };
}
