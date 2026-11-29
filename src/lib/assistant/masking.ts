/*
 * Claude gets placeholders, never names, PESEL, addresses or the case number. One Masker per turn: everything sent
 * to the model passes mask(), and only this turn's own masker restores what comes back. It is the strategist's
 * masker (src/lib/strategist/prompt.ts makeMasker) widened to the whole household and the letters' own fields.
 */
import { Masker } from "../mask";
import type { CaseSnapshot } from "../case/types";

const ADDRESS_KEY = /address|addressedTo/i;
const NAME_KEY = /^(full)?name$|applicant|recipient|holder|addressee/i;

export function makeMasker(c: CaseSnapshot): Masker {
  const fields = c.documents.flatMap((d) => Object.entries(d.extractedFields).filter((e): e is [string, string] => typeof e[1] === "string"));
  const names = [c.profile.fullName, ...(c.profile.household ?? []).map((m) => m.name),
    ...fields.filter(([k]) => NAME_KEY.test(k)).map(([, v]) => v)]
    .filter((n): n is string => !!n && n.trim().length > 1 && n.length <= 120);
  const whole = fields.filter(([k]) => ADDRESS_KEY.test(k)).map(([, v]) => v);
  // The person may type just the street, or just the postcode and town, so each comma part with a digit is masked too.
  const parts = whole.flatMap((v) => v.split(",").map((p) => p.trim()).filter((p) => p.length >= 6 && /\d/.test(p)));
  const addresses = [...whole, ...parts];
  const caseNumbers = [c.facts.caseNumber?.value, ...fields.filter(([k]) => k === "caseNumber").map(([, v]) => v)].filter((v): v is string => !!v);
  return new Masker({ names: [...new Set(names)], addresses, literals: [...new Set(caseNumbers)] });
}

/** Words that must never be cut from a sentence because they are the person's own names (guard G5 keeps them). */
export function protectedTerms(c: CaseSnapshot): string[] {
  return [c.profile.fullName, ...(c.profile.household ?? []).map((m) => m.name)]
    .flatMap((n) => (n ? n.split(/\s+/) : [])).filter((p) => [...p].length >= 3);
}
