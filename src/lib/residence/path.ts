import type { CaseSnapshot, ResidenceStage } from "@/lib/case/types";
import { checklist } from "./checklist";
import { filingRecord } from "./dates";
import { isIncomingResidenceLetter } from "./letters";

/** A stage position or the scheduled day passing is not evidence of completing the step. */
export function completedStages(c: CaseSnapshot, items = checklist(c)): Set<ResidenceStage> {
  const complete = new Set<ResidenceStage>();
  if (items.length && items.every(item => item.done)) complete.add("prepare");
  if (filingRecord(c)) {
    complete.add("file");
    if (c.profile.decision) complete.add("waiting");
  }
  const originals = c.documents.filter(isIncomingResidenceLetter);
  if (originals.length && originals.every(doc => {
    const deadlines = c.deadlines.filter(d => d.triggeredBy === doc.id && d.engine !== "ordynacja");
    return deadlines.length > 0 && deadlines.every(d => d.status === "done");
  })) complete.add("letter");
  // Appointments record a scheduled visit. The case has no attendance record.
  if (c.profile.decision) complete.add("decision");
  if (c.profile.decision?.cardCollectedOn) complete.add("after");
  return complete;
}
