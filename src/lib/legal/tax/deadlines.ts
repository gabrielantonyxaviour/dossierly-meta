/* Pure Ordynacja podatkowa arithmetic. Dates come from the caller; no model, clock or I/O. */
import { z } from "zod";
import { DeadlineInputError, addDays, addMonths, formatDay, parseIsoDate } from "../calendar";
import { holidayName, isDayOff, isSaturday } from "../holidays";
import { POSTING_RULE, POSTING_STEPS, RESTORATION_FACT, taxCitation, type TaxParagraph } from "./articles";
import { resolveTaxDelivery } from "./delivery";
import { taxDateSchema, taxDeliverySchema, type TaxDeadlineInput, type TaxDeadlineResult } from "./types";

export { DeadlineInputError } from "../calendar";
export type { TaxDeadlineInput, TaxDeadlineResult, TaxDelivery } from "./types";

const inputSchema = z.object({
  start: z.union([taxDeliverySchema, z.object({ kind: z.literal("letter_date"), date: taxDateSchema })])
    .nullish(),
  period: z.object({ amount: z.number().int().min(1).max(1000),
    unit: z.enum(["days", "weeks", "months"]) }).nullish(),
  fixedDate: taxDateSchema.nullish(),
  quote: z.string().max(1000).optional(),
  letterDate: taxDateSchema.nullish(),
  today: taxDateSchema.optional(),
});

function rollForward(date: string) {
  const skipped: string[] = [];
  let current = date;
  while (isSaturday(current) || isDayOff(current)) {
    skipped.push(`${formatDay(current)} (${isSaturday(current) ? "Saturday" : holidayName(current)?.en})`);
    current = addDays(current, 1);
  }
  return { date: current, skipped };
}

export function computeTaxDeadline(input: TaxDeadlineInput): TaxDeadlineResult {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    const period = parsed.error.issues.some((issue) => issue.path[0] === "period");
    throw new DeadlineInputError(period ? "invalid_period" : "invalid_date",
      period ? "Period must be 1–1000 whole days, weeks or months." : "Invalid tax deadline date or delivery mode.");
  }
  const i = parsed.data;
  const result: TaxDeadlineResult = {
    dueDate: null, startDate: null, deliveryDate: null, daysLeft: null,
    steps: [], warnings: [], rule: "Ordynacja podatkowa art. 12", citations: [], postingRule: POSTING_RULE,
  };
  const cite = (id: TaxParagraph) => result.citations.push(taxCitation(id));
  const quoted = i.quote ? ` The letter says: “${i.quote}”.` : "";
  if (i.fixedDate) {
    result.dueDate = i.fixedDate;
    // CitedDeadline needs a startDate: for fixed dates this is explicitly the printed date, not delivery.
    result.startDate = i.fixedDate;
    result.steps.push(`The letter sets the fixed date ${formatDay(i.fixedDate)}.${quoted}`);
    const rolled = rollForward(i.fixedDate);
    if (rolled.skipped.length) {
      result.warnings.push(`The printed date is a Saturday or day off. Art. 12 §5 may move it to ` +
        `${formatDay(rolled.date)}, but its application to an office-written date is unsettled. ` +
        `The calculation keeps the printed date, ${formatDay(i.fixedDate)}.`);
      cite("12.5");
    }
    result.rule = "Fixed printed date; Ordynacja podatkowa art. 12 §5 warning where applicable";
  } else if (!i.period) {
    result.warnings.push("No reply period was found. Check the letter itself or ask the tax office.");
  } else if (!i.start) {
    result.warnings.push("Tell us how the letter reached you, or supply the letter date if the period runs from it.");
  } else {
    const start = i.start;
    if (start.kind === "letter_date") {
      result.startDate = start.date;
      result.steps.push(`The period runs from the letter's own date, ${formatDay(start.date)}.`);
      result.warnings.push("The letter counts from its own date rather than delivery. " +
        "Periods normally run from delivery; confirm the wording with the office.");
    } else {
      const delivery = resolveTaxDelivery(start);
      result.startDate = delivery.date;
      result.deliveryDate = delivery.date;
      result.steps.push(...delivery.steps);
      result.warnings.push(...delivery.warnings);
      if (start.kind === "not_collected") cite("150.4");
      if (i.letterDate && delivery.date < i.letterDate) {
        result.warnings.push("Delivery is before the date printed on the letter. Check both dates.");
      }
      if (i.today && delivery.date > i.today) {
        result.warnings.push(delivery.deemed
          ? `The letter only counts as delivered on ${formatDay(delivery.date)}. ` +
            "Earlier collection or receipt changes the calculation."
          : "The delivery date is in the future. Check the entered date.");
      }
    }
    const { amount, unit } = i.period;
    const base = result.startDate;
    let nominal: string;
    const paragraph = unit === "days" ? "1" : unit === "weeks" ? "2" : "3";
    if (unit === "days") {
      nominal = addDays(base, amount);
      result.steps.push(`The starting day is not counted. Day 1 is ${formatDay(addDays(base, 1))}. ` +
        `Day ${amount} is ${formatDay(nominal)} (art. 12 §1).${quoted}`);
    } else if (unit === "weeks") {
      nominal = addDays(base, amount * 7);
      result.steps.push(`${amount} week(s) ends on the matching weekday, ${formatDay(nominal)} ` +
        `(art. 12 §2).${quoted}`);
    } else {
      const month = addMonths(base, amount);
      nominal = month.date;
      result.steps.push(`${amount} month(s) ends ${month.clamped ? "on the last day of the shorter month" :
        "on the matching day of the month"}, ${formatDay(nominal)} (art. 12 §3).${quoted}`);
    }
    cite(`12.${paragraph}`);
    const rolled = rollForward(nominal);
    result.dueDate = rolled.date;
    result.steps.push(rolled.skipped.length
      ? `Days skipped: ${rolled.skipped.join("; ")}. The deadline moves to ${formatDay(rolled.date)} (art. 12 §5).`
      : "That is not a Saturday, Sunday or public holiday, so the deadline stays (art. 12 §5).");
    result.rule = `Ordynacja podatkowa art. 12 §${paragraph}, §5, §6`;
    cite("12.5");
  }
  if (result.dueDate) {
    result.steps.push(...POSTING_STEPS);
    if (i.today) {
      result.daysLeft = Math.round((parseIsoDate(result.dueDate).getTime() -
        parseIsoDate(i.today).getTime()) / 86_400_000);
      if (result.daysLeft < 0) {
        result.warnings.push(`This deadline passed ${-result.daysLeft} day(s) ago.`, RESTORATION_FACT);
        cite("162.2");
      } else if (result.daysLeft === 0) result.warnings.push("The deadline ends today.");
      else if (result.daysLeft < 3) result.warnings.push(`Only ${result.daysLeft} days left.`);
    }
  }
  return result;
}
