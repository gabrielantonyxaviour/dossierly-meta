/* Duly's summary sections, exposed as data and plain text. No files fetched, PDFs, ZIPs, model or clock. */
import { z } from "zod";
import { computeTaxDeadline } from "./deadlines";
import { taxDateSchema, taxDeliverySchema } from "./types";

const text = (max: number) => z.string().trim().max(max);
const documentSchema = z.object({
  id: text(80).min(1), title: text(300).min(1), docType: text(80),
  status: z.enum(["needed", "requested", "received", "translated", "filed"]),
  ownerId: text(80).nullable(), dueDate: taxDateSchema.nullable(), note: text(1000).nullable(),
});
const letterSchema = z.object({
  id: text(80).min(1), title: text(300).min(1), office: text(300).nullable(), caseReference: text(120).nullable(),
  letterDate: taxDateSchema.nullable(), summary: text(4000), asks: z.array(text(600)).max(100),
  /** Already masked by the caller. This builder does not read or package original files. */
  maskedText: text(40000),
  files: z.array(z.object({ id: text(80), name: text(200), contentType: text(100) })).max(100),
  deadline: z.object({
    period: z.object({ amount: z.number().int().min(1).max(1000),
      unit: z.enum(["days", "weeks", "months"]) }).nullable(),
    from: z.enum(["delivery", "letter_date"]).nullable(),
    quote: text(1000), fixedDate: taxDateSchema.nullable(),
    delivery: taxDeliverySchema.nullable(),
  }),
});

export const adviserPackInputSchema = z.object({
  generatedAt: z.string().datetime({ offset: true }),
  /** Caller supplies the calendar date for warning/day-count comparisons. */
  today: taxDateSchema,
  case: z.object({
    id: text(80).min(1), title: text(300).min(1), office: text(300).nullable(), caseReference: text(120).nullable(),
    people: z.array(z.object({ id: text(80).min(1), label: text(160).min(1) })).max(20),
    documents: z.array(documentSchema).max(500), openQuestions: z.array(text(1000)).max(100),
    timeline: z.array(z.object({ at: taxDateSchema, label: text(1000), letterId: text(80).optional() })).max(1000),
  }),
  letters: z.array(letterSchema).max(500),
});
export type AdviserPackInput = z.infer<typeof adviserPackInputSchema>;

/** Recompute deadline maths from evidence, never trust a saved or model-generated due date. */
export function buildAdviserPack(raw: AdviserPackInput) {
  const input = adviserPackInputSchema.parse(raw);
  const letters = input.letters.map((letter) => {
    const d = letter.deadline;
    const start = d.from === "letter_date"
      ? letter.letterDate ? { kind: "letter_date" as const, date: letter.letterDate } : null
      : d.from === "delivery" ? d.delivery : null;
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
    `Generated: ${input.generatedAt}`,
    `Case: ${input.case.title}`,
    `Office: ${input.case.office ?? "Not recorded"}`,
    `Case reference: ${input.case.caseReference ?? "Not recorded"}`,
    `People: ${input.case.people.map((p) => p.label).join(", ") || "Not recorded"}`,
    "", "Letters",
    ...(letters.length ? letters.flatMap((l) => [
      `${l.letterDate ?? "Date unknown"} — ${l.title} (${l.id})`,
      `Office: ${l.office ?? "Not recorded"}; case reference: ${l.caseReference ?? "Not recorded"}`,
      l.summary, `Asks: ${l.asks.join("; ") || "None recorded"}`,
      `Delivery: ${l.calculation.deliveryDate ?? "Unknown or not used"}`,
      `Deadline: ${l.calculation.dueDate ?? "Not calculated"}`,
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
    "", "Open questions", ...(input.case.openQuestions.length ? input.case.openQuestions : [none]),
    "", "Information and calculations only, not legal or tax advice. Original files are not included.",
  ].join("\n");
  return { data, summary };
}
