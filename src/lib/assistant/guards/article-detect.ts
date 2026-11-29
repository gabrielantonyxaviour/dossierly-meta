import { normaliseDigits } from "./digits";

export type Act = "KPA" | "UoC" | "OP";
export interface Citation { article?: string; paragraph?: string; act?: Act }
const prefix = [
  "articles?", "art(?:ykuł(?:em|u|y)?|ykule)?", "ст(?:аття|атті|аттю|аттею|атей|атья|атьи|атью|атьёй|атье)?",
  "अनुच्छेद", "धारा", "आर्टिकल", "பிரிவு", "சட்டப்பிரிவு", "விதி",
].join("|");
const number = "(\\d{1,4}[a-zа-я]?)(?![\\p{L}\\d])";
const article = new RegExp(`(?<![\\p{L}])(?:${prefix})\\.?\\s*${number}`, "giu");
const conjunctions = "and|or|та|і|и|i|और|या|மற்றும்|அல்லது";
const nextNumber = new RegExp(`^\\s*(?:,\\s*(?:(?:and|і|и|i)\\s+)?|(?:${conjunctions})\\s+)${number}`, "iu");
const paragraph = new RegExp(`(?:§|ust\\.)\\s*${number}`, "giu");
const actNames: Array<[Act, RegExp]> = [
  ["UoC", /\b(?:uoc|act on foreigners|ustaw\S* o cudzoziemcach)\b/iu],
  ["KPA", /\b(?:k\.?p\.?a\.?|code of administrative procedure|kodeks\S* postępowania administracyjnego)\b/iu],
  ["OP", /\b(?:op|tax ordinance|ordynacj\S* podatkow\S*)\b/iu],
];

function actOf(fragment: string): Act | undefined {
  return actNames.find(([, re]) => re.test(fragment))?.[0];
}

export function citationsIn(input: string): Citation[] {
  const text = normaliseDigits(input);
  const citations: Citation[] = [];
  const matches = [...text.matchAll(article)];
  let previousAct: Act | undefined;
  for (const [i, m] of matches.entries()) {
    const before = text.slice(i ? matches[i - 1]!.index + matches[i - 1]![0].length : 0, m.index);
    const after = text.slice(m.index + m[0].length, matches[i + 1]?.index ?? text.length);
    // An act before the next article belongs to that article, not to this one.
    const beforeClause = before.split(/[,;]|\b(?:and|or)\b/iu).at(-1)!;
    const afterClause = after.split(/[,;]|\b(?:and|or)\b/iu)[0]!;
    const act = actOf(afterClause) ?? actOf(beforeClause) ?? previousAct;
    previousAct = act;
    const current = { article: m[1]!.toLowerCase(), act };
    citations.push(current);
    let tail = after;
    for (let next = nextNumber.exec(tail); next; next = nextNumber.exec(tail)) {
      citations.push({ article: next[1]!.toLowerCase(), act });
      tail = tail.slice(next[0].length);
    }
    for (const p of after.matchAll(paragraph)) citations.push({ ...current, paragraph: p[1]!.toLowerCase() });
  }
  for (const p of text.slice(0, matches[0]?.index ?? text.length).matchAll(paragraph)) {
    citations.push({ paragraph: p[1]!.toLowerCase(), act: actOf(text) });
  }
  return citations;
}

export function findArticleRefs(input: string): string[] {
  return citationsIn(input).flatMap((r) => r.article && !r.paragraph ? [r.article] : []);
}
