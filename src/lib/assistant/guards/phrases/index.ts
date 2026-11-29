import type { Locale } from "@/lib/i18n/locales";
import { en } from "./en";
import { hi } from "./hi";
import { ta } from "./ta";
import { uk } from "./uk";
import type { LangPhrases } from "./types";

export type { LangPhrases } from "./types";
export const PHRASES: Record<Locale, LangPhrases> = { en, hi, uk, ta };

type Kind = keyof LangPhrases;

/** Every language's patterns of one kind: a reply can come in a language other than the one asked for. */
export const allPhrases = (kind: Kind): RegExp[] => Object.values(PHRASES).flatMap((p) => p[kind]);

/** Curly apostrophes become straight ones, so one pattern covers both. */
const straight = (s: string) => s.replace(/[‘’ʼ]/g, "'");

export const matchesAny = (sentence: string, kind: Kind): boolean => {
  const s = straight(sentence);
  return allPhrases(kind).some((r) => r.test(s));
};
