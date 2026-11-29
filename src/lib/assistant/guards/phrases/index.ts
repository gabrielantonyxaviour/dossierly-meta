import { en } from "./en";
import { hi } from "./hi";
import { pl } from "./pl";
import { ru } from "./ru";
import { ta } from "./ta";
import { uk } from "./uk";
import type { LangPhrases } from "./types";

export type { LangPhrases } from "./types";
type Kind = keyof LangPhrases;
const languages: Partial<LangPhrases>[] = [en, hi, uk, ta, pl, ru];
const byKind = new Map<Kind, RegExp[]>();

export const allPhrases = (kind: Kind): RegExp[] => {
  let patterns = byKind.get(kind);
  if (!patterns) {
    patterns = languages.flatMap((p) => p[kind] ?? []);
    byKind.set(kind, patterns);
  }
  return patterns;
};

export function matchesAny(sentence: string, kind: Kind): boolean {
  const text = sentence.normalize("NFC").replace(/[‘’ʼ]/g, "'");
  return allPhrases(kind).some((pattern) => pattern.test(text));
}
