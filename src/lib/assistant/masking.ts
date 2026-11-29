import { Masker, type MaskType } from "../mask";
import type { CaseSnapshot } from "../case/types";

const ADDRESS_KEY = /address|addressee/i;
const NAME_KEY = /^(?:fullName|firstName|lastName|name|applicant(?:Name)?|recipient(?:Name)?|holder(?:Name)?|sender)$/i;
const PRIVATE_KEYS: Array<[RegExp, MaskType]> = [
  [/^(?:dateofbirth|dob|birthdate)$/i, "DOB"],
  [/passport(?:number|no|nr|id)?$/i, "PASSPORT"],
  [/(?:identitycard|idcard|residencecard|card)(?:number|no|nr|id)$/i, "CARD"],
];

function nameFromHeader(value: string) {
  return value.split(/[\n\r,<]/, 1)[0]!.trim().replace(/^["']|["']$/g, "");
}

/** One mask map per turn, shared by the question, history, case summary and every tool result. */
export function makeMasker(c: CaseSnapshot): Masker {
  const fields = c.documents.flatMap(d => Object.entries(d.extractedFields)
    .filter((e): e is [string, string] => typeof e[1] === "string"));
  const names = new Set([c.profile.fullName, ...(c.profile.household ?? []).map(m => m.name)]);
  const addresses = new Set(c.appointments.map(a => a.location.address).filter(Boolean));
  const literals = new Set([c.facts.caseNumber?.value]);
  const privateValues: { type: MaskType; value: string }[] = [];
  for (const [key, value] of fields) {
    if (NAME_KEY.test(key) || /^(?:addressedTo|addressee|fromEmail)$/i.test(key)) {
      const name = nameFromHeader(value);
      if (name && !/[@\d]/.test(name)) names.add(name);
    }
    if (ADDRESS_KEY.test(key)) {
      addresses.add(value);
      for (const part of value.split(/[,\r\n]+/).map(p => p.trim())) {
        if (/\d/.test(part)) addresses.add(part);
      }
    }
    if (/^(?:caseNumber|reference(?:Number)?)$/i.test(key)) literals.add(value);
    const type = PRIVATE_KEYS.find(([pattern]) => pattern.test(key.replace(/[_\s-]/g, "")))?.[1];
    if (type && value.trim()) privateValues.push({ type, value });
  }
  return new Masker({
    names: [...names].filter((n): n is string => !!n && n.trim().length > 1),
    addresses: [...addresses], literals: [...literals].filter((s): s is string => !!s),
    privateValues, matchNameVariants: true,
  });
}

/** Names protected by the G5 narration guard. */
export function protectedTerms(c: CaseSnapshot): string[] {
  return [c.profile.fullName, ...(c.profile.household ?? []).map(m => m.name)]
    .flatMap(n => n?.split(/\s+/) ?? []).filter(p => [...p].length >= 3);
}
