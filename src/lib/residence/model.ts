import type { HouseholdMember, PermitType, Profile, Voivodeship } from "@/lib/case/types";

import { warsawToday } from "@/lib/case/warsaw";

/*
 * Residence-case reference data. Sources (research of 13 Nov 2026, ~/Documents/poland/dossierly/research):
 *  - waits: MSWiA reply to interpellation 18089, 27 Jul 2026, average days for temporary permits in 2026;
 *  - fees: Ustawa o opłacie skarbowej (Dz.U. 2026 poz. 1395) annex part III pkt 2 (340 zł) and 2b (440 zł);
 *    card fee 100 zł, 50 zł for university students and under-16s (Mazowieckie fee table);
 *  - family: art. 159 ust. 1 (sponsor on a single permit needs 2 years of permits), income 823 zł per person (MOS Q&A).
 * Names stay in Polish: they are what the office and its letters use.
 */

export type VoivodeshipInfo = { name: string; seat: string; avgDays2026: number; office: string };

export const VOIVODESHIP_INFO: Record<Voivodeship, VoivodeshipInfo> = {
  dolnoslaskie: { name: "Dolnośląskie", seat: "Wrocław", avgDays2026: 303, office: "Dolnośląski Urząd Wojewódzki" },
  kujawsko_pomorskie: { name: "Kujawsko-Pomorskie", seat: "Bydgoszcz", avgDays2026: 541, office: "Kujawsko-Pomorski Urząd Wojewódzki" },
  lubelskie: { name: "Lubelskie", seat: "Lublin", avgDays2026: 386, office: "Lubelski Urząd Wojewódzki" },
  lubuskie: { name: "Lubuskie", seat: "Gorzów Wielkopolski", avgDays2026: 555, office: "Lubuski Urząd Wojewódzki" },
  lodzkie: { name: "Łódzkie", seat: "Łódź", avgDays2026: 386, office: "Łódzki Urząd Wojewódzki" },
  malopolskie: { name: "Małopolskie", seat: "Kraków", avgDays2026: 242, office: "Małopolski Urząd Wojewódzki" },
  mazowieckie: { name: "Mazowieckie", seat: "Warszawa", avgDays2026: 394, office: "Mazowiecki Urząd Wojewódzki" },
  opolskie: { name: "Opolskie", seat: "Opole", avgDays2026: 510, office: "Opolski Urząd Wojewódzki" },
  podkarpackie: { name: "Podkarpackie", seat: "Rzeszów", avgDays2026: 302, office: "Podkarpacki Urząd Wojewódzki" },
  podlaskie: { name: "Podlaskie", seat: "Białystok", avgDays2026: 447, office: "Podlaski Urząd Wojewódzki" },
  pomorskie: { name: "Pomorskie", seat: "Gdańsk", avgDays2026: 598, office: "Pomorski Urząd Wojewódzki" },
  slaskie: { name: "Śląskie", seat: "Katowice", avgDays2026: 658, office: "Śląski Urząd Wojewódzki" },
  swietokrzyskie: { name: "Świętokrzyskie", seat: "Kielce", avgDays2026: 325, office: "Świętokrzyski Urząd Wojewódzki" },
  warminsko_mazurskie: { name: "Warmińsko-Mazurskie", seat: "Olsztyn", avgDays2026: 273, office: "Warmińsko-Mazurski Urząd Wojewódzki" },
  wielkopolskie: { name: "Wielkopolskie", seat: "Poznań", avgDays2026: 339, office: "Wielkopolski Urząd Wojewódzki" },
  zachodniopomorskie: { name: "Zachodniopomorskie", seat: "Szczecin", avgDays2026: 465, office: "Zachodniopomorski Urząd Wojewódzki" },
};

/** Larger cities per voivodeship for the city select (seat first). Names in Polish, as on letters. */
export const CITIES: Record<Voivodeship, string[]> = {
  dolnoslaskie: ["Wrocław", "Wałbrzych", "Legnica", "Jelenia Góra"],
  kujawsko_pomorskie: ["Bydgoszcz", "Toruń", "Włocławek", "Grudziądz"],
  lubelskie: ["Lublin", "Zamość", "Chełm", "Biała Podlaska"],
  lubuskie: ["Gorzów Wielkopolski", "Zielona Góra"],
  lodzkie: ["Łódź", "Piotrków Trybunalski", "Pabianice"],
  malopolskie: ["Kraków", "Tarnów", "Nowy Sącz"],
  mazowieckie: ["Warszawa", "Radom", "Płock", "Siedlce"],
  opolskie: ["Opole", "Kędzierzyn-Koźle", "Nysa"],
  podkarpackie: ["Rzeszów", "Przemyśl", "Stalowa Wola", "Krosno"],
  podlaskie: ["Białystok", "Suwałki", "Łomża"],
  pomorskie: ["Gdańsk", "Gdynia", "Sopot", "Słupsk"],
  slaskie: ["Katowice", "Gliwice", "Częstochowa", "Sosnowiec", "Bielsko-Biała"],
  swietokrzyskie: ["Kielce", "Ostrowiec Świętokrzyski"],
  warminsko_mazurskie: ["Olsztyn", "Elbląg", "Ełk"],
  wielkopolskie: ["Poznań", "Kalisz", "Konin", "Piła"],
  zachodniopomorskie: ["Szczecin", "Koszalin", "Świnoujście"],
};

/** The voivodeship a known city belongs to (for cases that saved only a city). */
export const voivodeshipOfCity = (city: string | null | undefined): Voivodeship | null => {
  const c = (city ?? "").trim().toLowerCase();
  if (!c) return null;
  if (c === "warsaw") return "mazowieckie";
  return (Object.keys(CITIES) as Voivodeship[]).find((v) => CITIES[v].some((x) => x.toLowerCase() === c)) ?? null;
};

export const DEFAULT_VOIVODESHIP: Voivodeship = "mazowieckie";

/** The permit grounds with known fee amounts. */
export const GROUNDS = [
  "temporary_residence_work", "temporary_residence_blue_card", "temporary_residence_family",
  "temporary_residence_study", "temporary_residence_business",
] as const satisfies readonly PermitType[];
export type Ground = (typeof GROUNDS)[number];
export const isGround = (p: string | null | undefined): p is Ground => !!p && (GROUNDS as readonly string[]).includes(p);

/** Business stamp duty is 340 zł, standard card issuance is 100 zł. Office for Foreigners, read 2026-11-30:
 * https://www.gov.pl/attachment/b7e55827-aea1-4cbf-8f8c-d6c1c513d4d4
 */
export function stampDuty(p: PermitType | null | undefined): number | null {
  if (!isGround(p)) return null;
  return p === "temporary_residence_work" || p === "temporary_residence_blue_card" ? 440 : 340;
}

/** Standard card or the reduced fee for under-16s and university students on the study path. */
export function cardFee(under16: boolean, permitType?: PermitType | null): number {
  return under16 || permitType === "temporary_residence_study" ? 50 : 100;
}

/** Net monthly income the household needs for a family permit: 823 zł per person, sponsor included (MOS Q&A, since 1 Jan 2025). */
export const FAMILY_INCOME_PER_PERSON = 823;
export const familyIncomeNeeded = (members: number): number => FAMILY_INCOME_PER_PERSON * (1 + members);

/** Under 16 on `onDate` from a birth year alone: true only when certainly under 16 (born after onDate's year minus 16). */
export function under16From(birthYear: number | null, onDate: string): boolean {
  if (!birthYear) return false;
  const ageThisYear = Number(onDate.slice(0, 4)) - birthYear;
  return ageThisYear >= 0 && ageThisYear < 16;
}

export type FeeLine = { who: string; memberId: string; stamp: number; card: number };

type Applicant = { name: string; permitType: PermitType | null; under16?: boolean; birthYear?: number | null };

/** Return a pair of transfers for each known ground. An unspecified ground has no quote. */
export function feeLines(own: Applicant, household: HouseholdMember[], today = warsawToday()): FeeLine[] {
  const under16 = own.under16 || under16From(own.birthYear ?? null, today);
  const people = [{ ...own, id: "me", under16 }, ...household];
  return people.flatMap(({ name, id, permitType, under16 }) => {
    const stamp = stampDuty(permitType);
    return stamp === null ? [] : [{ who: name, memberId: id, stamp, card: cardFee(under16, permitType) }];
  });
}

/** Include every applicant, even when the office needs to confirm an unquoted fee. */
export function caseFees(profile: Profile, today = warsawToday()) {
  const household = profile.household ?? [];
  const own = {
    name: profile.fullName ?? "",
    permitType: profile.permitType,
    under16: profile.under16,
    birthYear: profile.birthYear,
  };
  const lines = feeLines(own, household, today);
  const people = [
    { id: "me", name: own.name, member: null },
    ...household.map(member => ({ id: member.id, name: member.name, member })),
  ].map(person => ({ ...person, fee: lines.find(line => line.memberId === person.id) }));
  return { lines, people };
}

export const feeTotal = (lines: FeeLine[]): number => lines.reduce((n, l) => n + l.stamp + l.card, 0);

/**
 * Official fee accounts where the research read them on the office's own page (Mazowieckie 24 Oct 2026, Pomorskie
 * Nov 2026). Elsewhere the app points to the office page instead of guessing.
 */
export const FEE_ACCOUNTS: Partial<Record<Voivodeship, { stamp: { to: string; account: string }; card: { to: string; account: string }; source: string }>> = {
  mazowieckie: {
    stamp: { to: "Centrum Obsługi Podatnika Urzędu m.st. Warszawy, ul. Obozowa 57", account: "21 1030 1508 0000 0005 5000 0070" },
    card: { to: "Mazowiecki Urząd Wojewódzki, Biuro Finansów, pl. Bankowy 3/5", account: "83 1010 1010 0137 1022 3100 0000" },
    source: "https://migrant.wsc.mazowieckie.pl/pl/wskazowki/oplaty",
  },
  pomorskie: {
    stamp: { to: "Urząd Miejski w Gdańsku", account: "31 1240 1268 1111 0010 3877 3935" },
    card: { to: "Pomorski Urząd Wojewódzki w Gdańsku", account: "07 1010 1140 0169 1322 3100 0000" },
    source: "https://wsc.gdansk.uw.gov.pl/pl/wskazowki/oplaty",
  },
};

/** Free legal aid and a lawyer directory. Dossierly is not a law firm and never picks one for you. */
export const LEGAL_HELP = [
  { id: "sip", name: "Stowarzyszenie Interwencji Prawnej (SIP)", url: "https://interwencjaprawna.pl/en/" },
  { id: "ocalenie", name: "Fundacja Ocalenie", url: "https://ocalenie.org.pl/en" },
  { id: "npp", name: "Nieodpłatna pomoc prawna", url: "https://np.ms.gov.pl/" },
  { id: "lawyer", name: "Krajowa Rada Radców Prawnych", url: "https://rejestr.kirp.pl/" },
] as const;
