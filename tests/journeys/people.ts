import type { PermitType, Profile, Situation, Voivodeship } from "@/lib/case/types";

export type Person = {
  name: string;
  situation: Situation;
  ground: PermitType;
  region: Voivodeship;
  city: string;
  organisation: string | null;
  fileBy: string | null;
  startBy: string | null;
  payer: NonNullable<Profile["employerPays"]>;
  note: string;
  fees: [number, number][];
  total: number | null;
};

export const ravi: Person = {
  name: "Ravi Shankar Iyer", situation: "first", ground: "temporary_residence_work", region: "malopolskie",
  city: "Kraków", organisation: "Pracownia Systemów Wisła", fileBy: "2027-02-20", startBy: "2026-12-26",
  payer: "no", note: "I hold an Indian passport. My visa ends on 20 February 2027. This is my first application.",
  fees: [[440, 100]], total: 540,
};
export const priya: Person = {
  ...ravi, name: "Priya Natarajan", situation: "renew", region: "mazowieckie", city: "Warszawa",
  organisation: "Projekt Lipa", fileBy: "2027-01-15", startBy: "2026-11-20", payer: "yes",
  note: "My job and employer are the same as on my current permit. HR will pay both fees.",
};
export const arjun: Person = {
  ...ravi, name: "Arjun Mehta", situation: "family", region: "dolnoslaskie", city: "Wrocław",
  organisation: "Studio Odra", fileBy: "2027-03-01", startBy: "2027-01-04",
  note: "I hold a work permit. My wife Kavya and our nine-year-old son Vihaan are applying with me.",
  fees: [[440, 100], [340, 100], [340, 50]], total: 1370,
};
export const kavya: Person = {
  ...arjun, name: "Kavya Mehta", situation: "first", ground: "temporary_residence_family", organisation: null,
  note: "My husband Arjun is my sponsor.", fees: [[340, 100]], total: 440,
};
export const vihaan: Person = {
  ...kavya, name: "Vihaan Mehta", note: "My parents are submitting my family permit. I am nine years old.",
  fees: [[340, 50]], total: 390,
};
export const household = [
  { name: kavya.name, relation: "spouse", birthYear: null, under16: false },
  { name: vihaan.name, relation: "child", birthYear: null, under16: true },
] as const;
export const oksana: Person = {
  ...ravi, name: "Oksana Melnyk", ground: "temporary_residence_study", region: "wielkopolskie", city: "Poznań",
  organisation: "Uniwersytet im. Adama Mickiewicza", fileBy: "2027-02-28", startBy: "2027-01-03",
  note: "I study full-time and have my current university certificate.", fees: [[340, 50]], total: 390,
};
export const karthik: Person = {
  ...priya, name: "Karthik Subramanian", ground: "temporary_residence_blue_card", region: "pomorskie", city: "Gdańsk",
  organisation: "Bałtyckie Systemy", fileBy: "2027-02-12", startBy: "2026-12-18", payer: "unsure",
  note: "My EU Blue Card is expiring. I have my diploma and the new employment contract.",
};
export const olena: Person = {
  ...ravi, name: "Olena Kovalenko", situation: "letter", fileBy: null, startBy: null,
  note: "I filed on 3 September 2026 and have received a summons.",
};
export const nadia: Person = {
  ...ravi, name: "Nadia Rahman", ground: "other", organisation: null,
  note: "I am applying to run my own translation business.", fees: [], total: null,
};
