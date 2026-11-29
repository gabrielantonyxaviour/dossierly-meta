"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { getActivePerson, subscribePerson } from "@/lib/client/person";
import type { PermitType, ResidenceStage } from "@/lib/case/types";

export type Relation = "self" | "spouse" | "child" | "parent" | "friend" | "client";
export type Person = {
  id: string;
  name: string;
  city: string | null;
  relation: Relation;
  permitType: PermitType | null;
  residenceStage: ResidenceStage;
  nextDeadline: { date: string; title: string } | null;
  openTasksCount: number;
  unreadLettersCount: number;
};
export type PersonDeadline = { id: string; personId: string; name: string; title: string; dueDate: string };

/** The selected person for this tab ("me" is the account holder). */
export function useActivePerson(): string {
  return useSyncExternalStore(subscribePerson, getActivePerson, () => "me");
}

/** Everyone this account runs a case for, holder first. Refreshes when the selection or a case changes. */
export function usePeople() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [error, setError] = useState(false);
  const refresh = useCallback(() => fetch("/api/people", { cache: "no-store" })
    .then((res) => (res.ok ? (res.json() as Promise<{ people: Person[] }>) : Promise.reject(new Error(String(res.status)))))
    .then((j) => { setPeople(j.people); setError(false); })
    .catch(() => setError(true)), []);
  useEffect(() => {
    void refresh();
    const on = () => void refresh();
    window.addEventListener("dossierly:case-changed", on);
    window.addEventListener("dossierly:people-changed", on);
    return () => { window.removeEventListener("dossierly:case-changed", on); window.removeEventListener("dossierly:people-changed", on); };
  }, [refresh]);
  return { people, error, refresh };
}

/** Every open deadline across all people, earliest first. */
export function usePeopleDeadlines() {
  const [deadlines, setDeadlines] = useState<PersonDeadline[] | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/people/deadlines", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { deadlines: [] }))
      .then((j: { deadlines: PersonDeadline[] }) => { if (live) setDeadlines(j.deadlines); })
      .catch(() => { if (live) setDeadlines([]); });
    return () => { live = false; };
  }, []);
  return deadlines;
}

export const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] ?? name;
