/* Duly's summary sections, exposed as data and plain text. No files fetched, PDFs, ZIPs, model or clock. */
import { z } from "zod";
import { receipt } from "../letter-confirmation";
import { computeTaxDeadline } from "./deadlines";
import { taxDeadlineEvidenceSchema } from "./evidence";
import { describeDelivery, generatedTime, packDeliverySchema } from "./pack-format";
import { taxDateSchema } from "./types";

const text = (max: number) => z.string().trim().max(max);
const documentSchema = z.object({
  id: text(80).min(1), title: text(300).min(1), docType: text(80),
  status: z.enum(["needed", "requested", "received", "translated", "filed"]),
  ownerId: text(80).nullable(), dueDate: taxDateSchema.nullable(), note: text(1000).nullable(),
});
const letterSchema = z.object({
  id: text(80).min(1), title: text(300).min(1), office: text(300).nullable(), caseReference: text(300).nullable(),
  letterDate: taxDateSchema.nullable(), summary: text(4000), asks: z.array(text(1000)).max(100),
  /** Already masked by the caller. This builder does not read or package original files. */
  maskedText: text(40000),
  files: z.array(z.object({ id: text(80), name: text(200), contentType: text(100) })).max(100),
  deadline: taxDeadlineEvidenceSchema.extend({ delivery: packDeliverySchema.nullable() }),
  recordedDeadline: z.object({ dueDate: taxDateSchema, rule: text(200).nullable(),
    steps: z.array(text(400)) }).nullable().optional(),
});

export const adviserPackInputSchema = z.object({
  generatedAt: z.string().datetime({ offset: true }),
  /** Caller supplies the calendar date for warning/day-count comparisons. */
  today: taxDateSchema,
  case: z.object({
    id: text(80).min(1), title: text(300).min(1), office: text(300).nullable(), caseReference: text(300).nullable(),
    people: z.array(z.object({ id: text(80).min(1), label: text(160).min(1) })).max(20),
    documents: z.array(documentSchema), openQuestions: z.array(text(1000)).max(100),
    openTasks: z.array(z.object({ id: text(80), letterId: text(80), title: text(200), detail: text(2000) })).optional(),
    timeline: z.array(z.object({ at: taxDateSchema, label: text(1000), letterId: text(80).optional() })),
  }),
  letters: z.array(letterSchema),
});
export type AdviserPackInput = z.infer<typeof adviserPackInputSchema>;

/** Recompute deadline maths from evidence, never trust a saved or model-generated due date. */
export function buildAdviserPack(raw: AdviserPackInput, timeZone?: string) {
  const input = adviserPackInputSchema.parse(raw);
  const letters = input.letters.map((letter) => {
    const d = letter.deadline;
    const start = d.from === "letter_date"
      ? letter.letterDate ? { kind: "letter_date" as const, date: letter.letterDate } : null
      : d.from === "delivery" ? receipt(d.delivery ?? undefined) : null;
    const calculation = computeTaxDeadline({
      start, period: d.period, fixedDate: d.fixedDate, quote: d.quote,
      letterDate: letter.letterDate, today: input.today,
    });
    return { ...letter, calculation };
  });
  const timeline = [...input.case.timeline].sort((a, b) => a.at.localeCompare(b.at));
  const data = { generatedAt: input.generatedAt, case: { ...input.case, timeline }, letters };
  const none = "None recorded.";
  const person = (id: string | null) => input.case.people.find((p) => p.id === id)?.label ?? "Not recorded";
  const summary = [
    "DOSSIERLY — CASE SUMMARY FOR YOUR TAX ADVISER",
    `Generated: ${generatedTime(input.generatedAt, timeZone)}`,
    `Case: ${input.case.title}`,
    `Office: ${input.case.office ?? "Not recorded"}`,
    `Case reference: ${input.case.caseReference ?? "Not recorded"}`,
    `People: ${input.case.people.map((p) => p.label).join(", ") || "Not recorded"}`,
    "", "Letters",
    ...(letters.length ? letters.flatMap((l) => [
      `${l.letterDate ?? "Date unknown"} — ${l.title}`,
      `Office: ${l.office ?? "Not recorded"}; case reference: ${l.caseReference ?? "Not recorded"}`,
      l.summary, `Asks: ${l.asks.join("; ") || "None recorded"}`,
      `Delivery: ${l.deadline.delivery ? describeDelivery(l.deadline.delivery) : "Unknown"}`,
      `Deadline: ${l.calculation.dueDate ?? "Not calculated"}`,
      ...(!l.calculation.dueDate && l.recordedDeadline ? [
        `Previously recorded deadline: ${l.recordedDeadline.dueDate} (${l.recordedDeadline.rule ?? "rule unknown"})`,
        ...l.recordedDeadline.steps,
      ] : []),
      `Source clause: ${l.deadline.quote || "Not recorded"}`,
      `Counting rule: ${l.calculation.rule}`,
      ...l.calculation.steps.map((s) => `  ${s}`),
      ...l.calculation.warnings.map((s) => `Check: ${s}`),
      ...l.calculation.citations.map((c) => `${c.label}: ${c.quote} (${c.url})`),
      `Source files (references only): ${l.files.map((f) => f.name).join(", ") || "None"}`, "",
    ]) : [none]),
    "Timeline", ...(timeline.length ? timeline.map((e) => `${e.at} — ${e.label}`) : [none]),
    "", "Documents",
    ...(input.case.documents.length ? input.case.documents.map((d) =>
      `${d.title} — ${d.status}; owner: ${person(d.ownerId)}; due: ${d.dueDate ?? "Not recorded"}` +
      (d.note ? `; ${d.note}` : "")) : [none]),
    "", "Open tasks", ...(input.case.openTasks?.length
      ? input.case.openTasks.map((t) => {
        const letter = letters.find((l) => l.id === t.letterId);
        return `${t.title}${letter ? ` (${letter.title})` : ""}${t.detail ? `: ${t.detail}` : ""}`;
      }) : [none]),
    "", "Open questions", ...(input.case.openQuestions.length ? input.case.openQuestions : [none]),
    "", "Information and calculations only, not legal or tax advice. Original files are not included.",
  ].join("\n");
  return { data, summary };
}
