import { incomingTitle } from "../case/letter-title";
import { taxConfirmation, residenceConfirmation } from "../legal/letter-confirmation";
import { authorityFamilySchema, authorityForLetter, issuingFamily, TAX_LETTER_KINDS, type AuthorityFamily } from "../legal/authority";
import { taxDeadlineEvidenceSchema, taxLetterEvidenceSchema, type TaxDeadlineEvidence } from "../legal/tax/evidence";
import { computeAuthorityDeadline } from "../legal/letter-deadline";
import { z } from "zod";
import { DOC_KINDS, FACT_KEYS } from "../case/types";
import { warsawDate } from "../case/next-step";
import { computeDeadline } from "../features/deadline";
import { LanguageSchema } from "../schemas";
import type { Extraction } from "./extract";
import type { MessageBody } from "./inbox";

/* A finding is one reviewable item read from one email. The user confirms or drops each before it reaches the case. */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const t = (max: number) => z.string().trim().min(1).max(max);
const o = (max: number) => z.string().trim().max(max);
const fid = z.string().regex(/^[a-z]{1,4}_[A-Za-z0-9_-]{4,60}$/);

export const letterIdFor = (messageId: string) => `doc_ltr_${messageId}`.slice(0, 64);

export const DOC_FIELDS = ["address", "startDate", "applicationAddress", "requestedBy"] as const;
export const sourceSchema = z.object({
  messageId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), subject: o(300), from: o(300),
  receivedAt: z.string().datetime({ offset: true }),
  deadlineEvidence: taxDeadlineEvidenceSchema.optional(), legalBasis: o(120).optional(), category: o(40).optional(),
  office: o(300).optional(), caseNumber: o(300).optional(), dateOnLetter: day.optional(), summary: o(400).optional(),
  authorityFamily: authorityFamilySchema.optional(), letterType: z.enum([...TAX_LETTER_KINDS, "other"]).optional(),
});
export const findingSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("fact"), id: fid, key: z.enum(FACT_KEYS), label: t(60), value: t(300), source: sourceSchema }),
  z.object({ kind: z.literal("appointment"), id: fid, title: t(200), date: day, time: z.string().regex(/^\d{2}:\d{2}$/).nullable(), place: o(160), address: o(300), purpose: o(500), bring: z.array(t(160)).max(12), source: sourceSchema }),
  z.object({ kind: z.literal("deadline"), id: fid, title: t(200), dueDate: day, steps: z.array(t(400)).max(20), rule: o(200), days: z.number().int().min(1).max(365).optional(), quote: o(400), consequence: o(300), source: sourceSchema }),
  z.object({
    kind: z.literal("document"), id: fid, title: t(200), docKind: z.enum(DOC_KINDS), status: z.enum(["have", "missing", "requested"]),
    /** Details read from the email, e.g. { address, startDate } for a lease or { applicationAddress } for the MOS confirmation. */
    taxEvidence: taxLetterEvidenceSchema.optional(),
    fields: z.partialRecord(z.enum(DOC_FIELDS), o(300)).optional(),
    /** The email attachment that IS this document; saved into the case on commit. */
    file: z.object({ attachmentId: z.string().regex(/^[A-Za-z0-9_=.@/-]{1,1024}$/), name: o(160), mime: z.enum(["application/pdf", "image/jpeg", "image/png", "image/webp"]) }).nullable().optional(),
    source: sourceSchema,
  }),
  z.object({ kind: z.literal("task"), id: fid, title: t(200), detail: o(2000), source: sourceSchema }),
]);
export type Finding = z.infer<typeof findingSchema>;
export type MailReading = {
  messageId: string; relevant: boolean; category: string; sender: string; summary: string;
  authorityFamily?: AuthorityFamily; letterType?: string; findings: Finding[];
};

/** Kinds the case holds once (one lease, one insurance…), whichever email mentioned them. */
const SINGLE_KINDS = new Set<string>(["passport", "rental_agreement", "health_insurance", "university_certificate", "photo", "upo"]);
export const docIdFor = (kind: string) => `doc_k_${kind}`;

export const FACT_LABELS: Record<(typeof FACT_KEYS)[number], string> = {
  caseNumber: "Case number", office: "Office", filedAt: "Application filed", upoReceivedAt: "UPO received", mosStatus: "MOS status", inpolStatus: "inPOL status",
};
export const KPA_URL = "https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=WDU19600300168";

/** Stable per email + item so re-reading the same email yields the same ids (idempotent commits and calendar writes). */
function stableId(prefix: string, messageId: string, part: string): string {
  let h = 2166136261;
  for (const c of `${messageId}:${part}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return `${prefix}_${messageId.slice(0, 24)}${h.toString(36)}`;
}

/** "art. 64 § 2 Kodeksu postępowania administracyjnego" → "KPA art. 64 § 2"; other acts stay as written. */
export function legalBasisLabel(raw: string | null | undefined): string | null {
  const text = (raw ?? "").trim();
  const m = /art\.?\s*(\d+[a-z]?)\s*(?:§\s*(\d+))?/i.exec(text);
  if (!m) return null;
  const kpa = /kpa|k\.p\.a|postępowania administracyjnego|postepowania administracyjnego/i.test(text);
  return kpa ? `KPA art. ${m[1]}${m[2] ? ` § ${m[2]}` : ""}` : text.slice(0, 120);
}

/** Days are counted under KPA art. 57; the rule shown on the case is what the letter is based on (a summons: art. 64 § 2). */
const COUNTING = [
  "Counted under KPA art. 57 § 1: the day of delivery is not counted.",
  "KPA art. 57 § 4: a deadline that ends on a Sunday, a public holiday or a Saturday moves to the next working day.",
  "KPA art. 57 § 5: posting your reply at a Polish post office or sending it through e-Doręczenia by that day counts as on time.",
];

const isForward = (msg: MessageBody) => msg.id.startsWith("inb_") || /^(fw|fwd):/i.test(msg.subject);

function deadlineFrom(
  e: NonNullable<Extraction["deadline"]>, msg: MessageBody, language: string, evidence: TaxDeadlineEvidence,
) {
  const lang = LanguageSchema.catch("en").parse(language);
  const basis = legalBasisLabel(e.legalBasis);
  // The forwarding timestamp says nothing about when the office served the original letter.
  if (evidence.period && e.from === "delivery" && evidence.delivery) {
    const counted = computeAuthorityDeadline("residence", {
      start: evidence.delivery, period: evidence.period, quote: e.quote, legalBasis: e.legalBasis,
    });
    if (counted) return { dueDate: counted.dueDate, steps: counted.steps, ...(e.days ? { days: e.days } : {}), rule: counted.rule };
  } else if (e.days && e.from && !(isForward(msg) && e.from === "delivery")) {
    const deliveryDate = warsawDate(msg.receivedAt);
    const c = computeDeadline({ rule: { days: e.days, from: e.from, quote: e.quote }, deliveryDate, letterDate: e.letterDate, language: lang });
    if (c) {
      const why = e.from === "delivery" ? [`Delivery taken as the day this email arrived (${deliveryDate}); if the letter was delivered on another day, tell me and I will recount.`] : [];
      const steps = [...why, ...c.steps.slice(0, -1), ...COUNTING, ...c.steps.slice(-1)];
      return { dueDate: c.date, steps: steps.slice(0, 20), days: e.days, rule: basis ?? `${e.days} days from ${e.from === "delivery" ? "delivery" : "the letter date"} (KPA art. 57)` };
    }
  }
  if (e.statedDate) return { dueDate: e.statedDate, steps: [`The email states the date ${e.statedDate} directly.`], rule: basis ?? "Date stated in the letter" };
  return null;
}


function deadlineEvidenceFrom(x: Extraction): TaxDeadlineEvidence {
  const d = x.deadline;
  const amount = d?.amount ?? d?.days;
  const unit = d?.unit ?? (d?.days ? "days" : null);
  return { period: amount && unit ? { amount, unit } : null, from: d?.from ?? null, quote: d?.quote ?? "",
    fixedDate: d?.statedDate ?? null, delivery: x.delivery ?? null };
}

/** Forwarded tax email timestamps are not proof of delivery. Only extracted delivery evidence is counted. */
function taxDeadlineFrom(x: Extraction, evidence: TaxDeadlineEvidence) {
  const e = x.deadline;
  if (!e) return null;
  const letterDate = x.dateOnLetter ?? e.letterDate;
  const start = evidence.from === "letter_date" && letterDate ? { kind: "letter_date" as const, date: letterDate }
    : evidence.from === "delivery" ? evidence.delivery : null;
  const r = computeAuthorityDeadline("tax", { ...evidence, start, letterDate });
  return r ? { dueDate: r.dueDate, steps: [...r.steps, ...r.warnings].map((s) => s.slice(0, 400)).slice(0, 20),
    rule: r.rule, ...(e.days ? { days: e.days } : {}) } : null;
}

const FILE_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
/** The attachment the model named, or the only document-like attachment when it named none. */
function attachmentFor(msg: MessageBody, name: string | null) {
  const files = msg.attachments.filter((a) => (FILE_TYPES as readonly string[]).includes(a.mime) && a.id && a.size <= 4_000_000);
  const hit = (name && files.find((a) => a.name.toLowerCase() === name.toLowerCase())) || (files.length === 1 ? files[0] : null);
  return hit ? { attachmentId: hit.id, name: hit.name.slice(0, 160), mime: hit.mime as (typeof FILE_TYPES)[number] } : null;
}

export function buildFindings(msg: MessageBody, x: Extraction, language: string): MailReading {
  const senderFamily = issuingFamily("other", x.sender);
  const office = x.facts.office || (senderFamily !== "other" && senderFamily === x.authorityFamily ? x.sender : undefined);
  const family = issuingFamily(x.authorityFamily, office, x.deadline?.legalBasis);
  const evidence = deadlineEvidenceFrom(x);
  const source = {
    messageId: msg.id.slice(0, 64), subject: msg.subject.slice(0, 300), from: msg.from.slice(0, 300),
    receivedAt: msg.receivedAt, category: x.category,
    deadlineEvidence: x.deadline ? evidence : undefined, legalBasis: x.deadline?.legalBasis ?? undefined,
    authorityFamily: family, letterType: x.letterType ?? "other",
    office, caseNumber: x.facts.caseNumber || undefined,
    dateOnLetter: x.dateOnLetter ?? x.deadline?.letterDate ?? undefined, summary: x.summary,
  };
  const out: Finding[] = [];
  if (x.relevant) {
    for (const key of FACT_KEYS) {
      const value = x.facts[key as keyof typeof x.facts];
      if (family === "residence" && value) out.push({ kind: "fact", id: stableId("fct", msg.id, key), key, label: FACT_LABELS[key], value, source });
    }
    const a = x.appointment;
    if (a?.title && a.date) out.push({ kind: "appointment", id: stableId("apt", msg.id, "appointment"), title: a.title, date: a.date, time: a.time, place: a.place, address: a.address, purpose: a.purpose, bring: a.bring.filter(Boolean), source });
    const d = x.deadline;
    const engineFamily = authorityForLetter(family, office, d?.legalBasis);
    const computed = d?.title ? (engineFamily === "residence" ? deadlineFrom(d, msg, language, evidence)
      : engineFamily === "tax" ? taxDeadlineFrom(x, evidence) : null) : null;
    if (d && computed) out.push({ kind: "deadline", id: stableId("ddl", msg.id, "deadline"), title: d.title, ...computed, quote: d.quote, consequence: d.consequence, source });
    if (family === "tax" && d && !computed) {
      out.push({ kind: "task", id: stableId("tsk", msg.id, "tax_delivery"),
        title: taxConfirmation,
        detail: "The reply date was not calculated: the original delivery date, start rule or period is unknown. " +
          "The forwarding timestamp is not used as delivery. Check the letter and delivery receipt.", source });
    } else if (engineFamily === "residence" && evidence.period && d?.from === "delivery"
      && isForward(msg) && !computed) {
      out.push({
        kind: "task", id: stableId("tsk", msg.id, "delivery"), title: residenceConfirmation,
        detail: `The forwarded letter gives ${evidence.period.amount} ${evidence.period.unit} from delivery. ` +
          `Check the delivery receipt to count the reply deadline. ${d.quote}`,
        source,
      });
    }
    const docs = x.documents.filter((doc) => doc.title);
    const ad = x.addresses;
    // Docs the model named come first; a filing confirmation added only because the address is mentioned (e.g. in a
    // summons) never takes a file: the email's PDF is that letter, not the confirmation.
    const named = docs.length;
    if (family === "residence" && ad.application && !docs.some((d) => d.kind === "upo")) docs.push({ title: "MOS filing confirmation", kind: "upo", status: "have", attachment: null });
    docs.forEach((doc, i) => {
      const fields: Record<string, string> = {};
      if (doc.kind === "upo" && ad.application) fields.applicationAddress = ad.application;
      if (doc.kind === "rental_agreement" && doc.status === "have" && ad.current) { fields.address = ad.current; if (ad.currentFrom) fields.startDate = ad.currentFrom; }
      out.push({
        kind: "document", id: SINGLE_KINDS.has(doc.kind) ? docIdFor(doc.kind) : stableId("doc", msg.id, `${i}:${doc.title.toLowerCase()}`),
        title: doc.title, docKind: doc.kind, status: doc.status, ...(Object.keys(fields).length ? { fields } : {}),
        file: doc.status === "have" && i < named ? attachmentFor(msg, doc.attachment) : null, source,
      });
    });
    if (family !== "residence") {
      const requested = out.filter((f): f is Extract<Finding, { kind: "document" }> => f.kind === "document" && f.status !== "have");
      out.push({ kind: "document", id: letterIdFor(msg.id), title: incomingTitle(source),
        docKind: "letter", status: "have", source,
        ...(family === "tax" ? { taxEvidence: {
          asks: [...requested.map((f) => f.title), ...x.tasks.map((task) => task.title).filter(Boolean)],
          asksLocal: x.asksLocal, requestedDocumentIds: requested.map((f) => f.id),
          deadline: evidence,
        } } : {}),
      });
    }
    x.tasks.filter((task) => task.title).slice(0, 5).forEach((task, i) => out.push({ kind: "task", id: stableId("tsk", msg.id, `task${i}`), title: task.title, detail: task.detail, source }));
  }
  const parsed = out.flatMap((f) => { const r = findingSchema.safeParse(f); return r.success ? [r.data] : []; });
  return { messageId: msg.id, relevant: x.relevant && parsed.length > 0, category: x.category,
    sender: x.sender || msg.from, summary: x.summary, authorityFamily: family,
    letterType: x.letterType, findings: parsed };
}

/** Older reviewed inbox reads represented every office and reference as standalone case facts. */
export function isolateLetterFacts(findings: Finding[]): Finding[] {
  const messages = new Map<string, Finding[]>();
  for (const f of findings) {
    const group = messages.get(f.source.messageId);
    if (group) group.push(f);
    else messages.set(f.source.messageId, [f]);
  }
  return [...messages.values()].flatMap((group) => {
    const facts = group.filter((f) => f.kind === "fact");
    if (!facts.length) return group;
    const s = group[0].source;
    const office = s.office || facts.find((f) => f.key === "office")?.value;
    const family = issuingFamily(s.authorityFamily, office);
    if (family === "residence") return group;
    const source = { ...s, authorityFamily: family, office,
      caseNumber: s.caseNumber || facts.find((f) => f.key === "caseNumber")?.value };
    const id = letterIdFor(s.messageId);
    const items: Finding[] = group.filter((f) => f.kind !== "fact").map((f) => ({ ...f, source }));
    if (!items.some((f) => f.id === id)) {
      items.push({ id, kind: "document", docKind: "letter", title: incomingTitle(source),
        status: "have", source });
    }
    return items;
  });
}
