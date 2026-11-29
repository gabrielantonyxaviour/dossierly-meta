import { defaultProfile, type CaseSnapshot } from "@/lib/case/types";
import { currentStage } from "@/lib/residence/stage";
import type { Env } from "@/lib/server/env";
import { HOLDER } from "./identity";
import type { PersonRow } from "./schema";
import { openPerson, personRows } from "./store";

export function displayName(row: PersonRow, snapshot: CaseSnapshot) {
  return snapshot.profile.fullName ?? (row.id === HOLDER ? "Account holder" : row.name ?? "Unnamed person");
}

function unreadLetters(c: CaseSnapshot) {
  const read = new Set(c.events.filter(e => e.type === "letter_read").flatMap(e => e.refs));
  // The mail reader can save a PDF and a watcher summary for the same incoming message.
  const aliases = new Map<string, string>();
  for (const event of c.events) {
    if (event.type !== "email_received" || !event.id.startsWith("evt_")) continue;
    const summary = event.refs.find(id => id.startsWith("ltr_"));
    if (summary) aliases.set(("doc_ltr_" + event.id.slice(4)).slice(0, 64), summary);
  }
  const letters = new Set<string>();
  const opened = new Set<string>();
  for (const doc of c.documents) {
    if (doc.kind !== "letter" || doc.status !== "have" || doc.source === "agent") continue;
    const id = aliases.get(doc.id) ?? doc.id;
    letters.add(id);
    if (doc.readAt || read.has(doc.id)) opened.add(id);
  }
  return letters.size - opened.size;
}

export function personSummary(row: PersonRow, c: CaseSnapshot) {
  const next = c.deadlines.find(d => d.status === "open");
  return {
    id: row.id,
    name: displayName(row, c),
    city: c.profile.city,
    relation: c.profile.relation ?? row.relation,
    permitType: c.profile.permitType,
    residenceStage: currentStage(c),
    nextDeadline: next ? { date: next.dueDate, title: next.title } : null,
    openTasksCount: c.tasks.filter(t => t.status === "open").length,
    unreadLettersCount: unreadLetters(c),
  };
}

/** POST can acknowledge its atomic D1 insert even when the DO is unavailable. First access seeds the same data. */
export function newPersonSummary(row: PersonRow) {
  return personSummary(row, {
    profile: { ...defaultProfile(), fullName: row.name, permitType: row.permit_type },
    facts: {}, documents: [], tasks: [], events: [], deadlines: [], appointments: [],
  });
}

export async function householdCases(env: Env, accountId: string) {
  const rows = await personRows(env, accountId);
  return Promise.all(rows.map(async row => {
    const c = await openPerson(env, accountId, row);
    return { row, snapshot: await c.snapshot() };
  }));
}

export async function combinedDeadlines(env: Env, accountId: string) {
  const cases = await householdCases(env, accountId);
  return cases.flatMap(({ row, snapshot }) => snapshot.deadlines.filter(d => d.status === "open").map(d => ({
    ...d, personId: row.id, name: displayName(row, snapshot),
  }))).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.personId.localeCompare(b.personId)
    || a.id.localeCompare(b.id));
}
