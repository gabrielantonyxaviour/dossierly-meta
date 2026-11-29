import { z } from "zod";

export const AUTHORITY_FAMILIES = ["residence", "tax", "other"] as const;
export const authorityFamilySchema = z.enum(AUTHORITY_FAMILIES);
export type AuthorityFamily = z.infer<typeof authorityFamilySchema>;

export const TAX_LETTER_KINDS = [
  "tax_explanations", "tax_documents", "tax_return_correction", "tax_proceedings_opened",
  "tax_assessment", "tax_checking_activities", "tax_audit",
] as const;

export const TAX_NO_ADVICE = "For tax letters, describe the office's request and supplied facts only. " +
  "Never recommend a tax or legal strategy, correcting returns, payment or appeals. A reply draft only " +
  "lists documents confirmed as held; never invent an enclosure, admission or statement about joint-return " +
  "eligibility, a foreign marriage or a property regime. Never claim a document was filed or sent.";

export const AUTHORITY_READING_RULE = `Classify authorityFamily from the ISSUING office, not an office mentioned in
an enclosure: residence = wojewoda / urząd wojewódzki / UdSC / Wydział Spraw Cudzoziemców; tax = urząd skarbowy,
izba administracji skarbowej / KAS / e-Urząd Skarbowy; otherwise other. Tax letter kinds: tax_explanations =
wezwanie do złożenia wyjaśnień; tax_documents = wezwanie do przedłożenia dokumentów; tax_return_correction =
wezwanie do korekty zeznania; tax_proceedings_opened = postanowienie o wszczęciu postępowania podatkowego;
tax_assessment = decyzja wymiarowa; tax_checking_activities = informacja o czynnościach sprawdzających;
tax_audit = kontrola. Extract only printed periods, including weeks and months; never infer a statutory period
or compute a deadline date. Record a fixed printed deadline as a date in the schema's fixed-date field.
${TAX_NO_ADVICE}`;

/** Recognised issuing headers override a mistaken label. Missing labels support stored legacy reads. */
export function issuingFamily(
  declared: AuthorityFamily | undefined, office?: string | null, legalBasis?: string | null,
): AuthorityFamily {
  const header = (office ?? "").normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/g, "l");
  if (/skarbow|\bKAS\b|krajow\w* administracj/i.test(header)) return "tax";
  if (/wojewod|\bUdSC\b|cudzoziemc/i.test(header)) return "residence";
  if (declared) return declared;
  if (/ordynacj\w* podatkow/i.test(legalBasis ?? "")) return "tax";
  // Only old records omit the field. New readers explicitly emit "other" for unidentified authorities.
  return "residence";
}

/** An explicitly cited KPA can govern another issuer's deadline without making it a residence letter. */
export function authorityForLetter(
  declared: AuthorityFamily | undefined, office?: string | null, legalBasis?: string | null,
): AuthorityFamily {
  const issuer = issuingFamily(declared, office, legalBasis);
  if (issuer === "other" && /\bKPA\b|k\.p\.a|postępowania administracyjnego/i.test(legalBasis ?? "")) return "residence";
  return issuer;
}
