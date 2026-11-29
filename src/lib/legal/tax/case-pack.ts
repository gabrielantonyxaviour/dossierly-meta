import type { CaseDocument, CaseSnapshot } from "../../case/types";
import { warsawDate, warsawToday } from "../../case/next-step";
import { stableDocId } from "../../watch/letter";
import { buildAdviserPack, type AdviserPackInput } from "./adviser-pack";
import { requestedDocuments, requestsOf } from "./evidence";
import { taxDateSchema } from "./types";

type PackLetter = AdviserPackInput["letters"][number];

export async function caseAdviserPack(
  snap: CaseSnapshot, selected: CaseDocument, caseId: string, now = new Date(), timeZone?: string,
) {
  const tax = snap.documents.filter((d) => d.kind === "letter" && !d.extractedFields.draft
    && d.extractedFields.authorityFamily === "tax");
  // Older watcher runs saved the same email under both its onboarding ID and its watcher ID.
  const canonical = new Map(tax.map((d) => [d.id, d.id]));
  for (const doc of tax.filter((d) => d.id.startsWith("doc_ltr_"))) {
    const watcher = await stableDocId("ltr", doc.id.slice("doc_ltr_".length));
    if (canonical.has(watcher)) canonical.set(watcher, doc.id);
  }
  const selectedId = canonical.get(selected.id);
  const sources = tax.filter((d) => canonical.get(d.id) === d.id);
  sources.sort((a, b) => Number(b.id === selectedId) - Number(a.id === selectedId));
  const deadlines = new Map(snap.deadlines.flatMap((d) => {
    const letterId = d.triggeredBy && canonical.get(d.triggeredBy);
    return letterId ? [[d.id, { letterId, deadline: d }] as const] : [];
  }));
  const letters: PackLetter[] = sources.map((doc) => {
    const f = doc.extractedFields;
    const evidence = doc.taxEvidence;
    const saved = [...deadlines.values()].find((d) => d.letterId === doc.id)?.deadline;
    return {
      id: doc.id, title: doc.title, office: f.office || null, caseReference: f.caseNumber || null,
      letterDate: taxDateSchema.safeParse(f.dateOnLetter).data ?? null, summary: f.summary || doc.title,
      asks: requestsOf(doc),
      deadline: evidence?.deadline ?? doc.deadlineEvidence
        ?? { period: null, from: null, delivery: null, fixedDate: null, quote: f.deadlineQuote || "" },
      recordedDeadline: saved ? { dueDate: saved.dueDate, steps: saved.computation.steps, rule: saved.computation.rule } : null,
      maskedText: "", files: doc.fileKey ? [{
        id: doc.id, name: f.file?.slice(0, 200) || "Original letter", contentType: "",
      }] : [],
    };
  });
  const requested = new Set(sources.flatMap((d) => requestedDocuments(d, snap.documents).map((req) => req.id)));
  const eventSources = new Map<string, string>();
  const timeline = snap.events.flatMap((e) => {
    const letterId = e.refs.map((id) => canonical.get(id)).find(Boolean);
    if (!letterId) return [];
    for (const ref of e.refs) eventSources.set(ref, letterId);
    return [{ at: warsawDate(e.at), letterId, label: e.summary }];
  });
  const openTasks = snap.tasks.flatMap((t) => {
    const oldPhoto = /^tsk_(lk_[a-z0-9]+)_\d+$/i.exec(t.id);
    const letterId = (t.letterId && canonical.get(t.letterId))
      || (t.dueDeadlineId && deadlines.get(t.dueDeadlineId)?.letterId)
      || eventSources.get(t.id) || (oldPhoto && canonical.get(`doc_${oldPhoto[1]}`));
    return t.status === "open" && letterId ? [{ id: t.id, title: t.title, detail: t.detail, letterId }] : [];
  });
  return buildAdviserPack({
    generatedAt: now.toISOString(), today: warsawToday(now), letters,
    case: { id: caseId, title: selected.title, office: selected.extractedFields.office || null,
      caseReference: selected.extractedFields.caseNumber || null,
      people: snap.profile.fullName ? [{ id: "applicant", label: snap.profile.fullName }] : [],
      documents: snap.documents.filter((d) => requested.has(d.id)).map((d) => ({
        id: d.id, title: d.title, docType: d.kind,
        status: d.status === "have" ? "received" : d.status === "missing" ? "needed" : "requested",
        ownerId: null, dueDate: null, note: null,
      })),
      timeline, openTasks, openQuestions: [],
    },
  }, timeZone);
}
