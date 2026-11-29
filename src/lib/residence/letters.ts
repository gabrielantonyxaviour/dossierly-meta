import type { CaseDocument, CaseSnapshot, Deadline } from "../case/types";

export function isIncomingLetter(doc: CaseDocument): boolean {
  const fields = doc.extractedFields;
  return doc.kind === "letter" && doc.status === "have" && doc.source !== "agent"
    && !("draft" in fields) && !fields.triggeredBy;
}

export function isIncomingResidenceLetter(doc: CaseDocument): boolean {
  return isIncomingLetter(doc) && (doc.extractedFields.authorityFamily ?? "residence") === "residence";
}

const byDueDate = (a: Deadline, b: Deadline) =>
  a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id);

export function openResidenceLetterDeadlines(c: CaseSnapshot): Deadline[] {
  const originals = new Set(c.documents.filter(isIncomingResidenceLetter).map((doc) => doc.id));
  return c.deadlines.filter((d) => d.status === "open" && d.engine !== "ordynacja"
    && d.triggeredBy !== null && originals.has(d.triggeredBy)).sort(byDueDate);
}

/** Put originals with an outstanding deadline first, then show other received letters newest first. */
export function letterPicker(c: CaseSnapshot): CaseDocument[] {
  const rank = new Map<string, number>();
  for (const deadline of openResidenceLetterDeadlines(c)) {
    const id = deadline.triggeredBy;
    if (id && !rank.has(id)) rank.set(id, rank.size);
  }
  return c.documents.filter(isIncomingResidenceLetter).sort((a, b) =>
    (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size)
    || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

export function letterDetails(c: CaseSnapshot, doc: CaseDocument) {
  const linked = c.deadlines.filter((d) => d.triggeredBy === doc.id && d.engine !== "ordynacja").sort(byDueDate);
  const deadline = linked.find((d) => d.status === "open") ?? linked[0] ?? null;
  const ids = new Set(linked.map((d) => d.id));
  const tasks = c.tasks.filter((task) => task.letterId ? task.letterId === doc.id
    : task.dueDeadlineId !== null && ids.has(task.dueDeadlineId));
  return { deadline, tasks };
}
