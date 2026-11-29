"use client";
import { createContext, useContext, type ReactNode } from "react";
import { firstNameOf, useActivePerson } from "@/components/app/people/usePeople";
import { useT } from "@/lib/i18n/client";
import type { T } from "@/lib/i18n/translate";
import { MESSAGES } from "@/messages";

/** The supplied profile belongs to the selected case. The holder keeps the original setup wording. */
const Subject = createContext<string | null>(null);

export function SetupCopy({ fullName, children }: { fullName?: string | null; children: ReactNode }) {
  const active = useActivePerson();
  const setup = useT("setup");
  const name = active === "me" ? null : firstNameOf(fullName ?? "") || setup("applicant");
  return <Subject.Provider value={name}>{children}</Subject.Provider>;
}

export function useSetupT(namespace: "residence" | "onboarding" | "prepare"): T {
  const name = useContext(Subject);
  const original = useT(namespace);
  const helper = useT("setup");
  return (key, vars) => {
    const variant = `${key}Other`;
    return name && Object.hasOwn(MESSAGES.en.setup, variant) ? helper(variant, { ...vars, name }) : original(key, vars);
  };
}
