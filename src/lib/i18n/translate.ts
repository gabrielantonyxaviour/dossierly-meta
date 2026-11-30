import { BUSINESS_DOCUMENTS } from "@/lib/residence/business";
import { DEFAULT_LOCALE, type Locale } from "./locales";
import { MESSAGES, type Namespace } from "@/messages";

export type Vars = Record<string, string | number>;
export type T = (key: string, vars?: Vars) => string;

const fill = (s: string, vars?: Vars) =>
  vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;

// The source-backed English checklist is available while the catalogue translations are prepared.
const businessChecks = Object.fromEntries(Object.entries(BUSINESS_DOCUMENTS).flatMap(([key, [title, detail]]) => [
  [`check_${key}`, title], [`check_${key}Sub`, detail],
]));

export function messageFor(locale: Locale, ns: Namespace, key: string): string | undefined {
  const own: Record<string, string> = MESSAGES[locale][ns] ?? {};
  if (Object.hasOwn(own, key)) return own[key];
  if ((ns === "residence" && key === "permitShort_temporary_residence_business") ||
      ((ns === "time" || ns === "people") && key === "permit_temporary_residence_business")) {
    return MESSAGES[locale].tour?.reasonBusiness;
  }
  if (locale === "en" && ns === "residence" && Object.hasOwn(businessChecks, key)) return businessChecks[key];
}

/** The locale's string, then English, then the key itself. */
export function translator(locale: Locale, ns: Namespace): T {
  return (key, vars) => fill(messageFor(locale, ns, key) ?? messageFor(DEFAULT_LOCALE, ns, key) ?? key, vars);
}
