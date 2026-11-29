import { parseIsoDate } from "./calendar";
import type { AuthorityFamily } from "./authority";
import { computeKpaDeadline, type ComputedDeadline, type DeadlineStart } from "./deadlines";
import { computeTaxDeadline } from "./tax/deadlines";
import type { TaxDeadlineInput, TaxDeadlineStart } from "./tax/types";

export type LetterDeadlineInput = Omit<TaxDeadlineInput, "start"> & {
  start?: DeadlineStart | TaxDeadlineStart | null;
  legalBasis?: string | null;
};

/** The only bridge from authority classification to the legal engines. Other authorities stay uncalculated. */
export function computeAuthorityDeadline(
  family: AuthorityFamily,
  input: LetterDeadlineInput,
): ComputedDeadline | null {
  if (family === "other") return null;
  const { start } = input;
  if (family === "tax") {
    const taxStart: TaxDeadlineStart | null = !start ? null
      : start.kind === "delivery" ? { kind: "signed", date: start.date }
        : start.kind === "notice" ? { kind: "not_collected", firstNoticeDate: start.firstNoticeDate }
          : start.kind === "electronic" ? { kind: "electronic_opened", date: start.date }
            : start.kind === "letter_date" ? { kind: "letter_date", date: start.date } : start as TaxDeadlineStart;
    const result = computeTaxDeadline({ ...input, start: taxStart });
    return result.dueDate && result.startDate ? { ...result, dueDate: result.dueDate, startDate: result.startDate } : null;
  }
  // The unopened e-US presumption belongs only to tax. Do not apply it to residence cases.
  if (input.fixedDate) {
    parseIsoDate(input.fixedDate);
    return { dueDate: input.fixedDate, startDate: input.fixedDate, rule: "Date stated in the letter",
      steps: [`The letter sets the fixed date ${input.fixedDate}.`, ...(input.quote ? [input.quote] : [])],
      warnings: [], citations: [] };
  }
  if (!start || !input.period) return null;
  if (start.kind === "electronic_unopened" && "channel" in start && start.channel === "e_urzad_skarbowy") return null;
  const kpaStart: DeadlineStart = start.kind === "signed" || start.kind === "picked_up"
    ? { kind: "delivery", date: start.date }
    : start.kind === "not_collected" ? { kind: "notice", firstNoticeDate: start.firstNoticeDate }
      : start.kind === "electronic_opened" ? { kind: "electronic", date: start.date } : start;
  return computeKpaDeadline({ ...input, start: kpaStart, period: input.period });
}
