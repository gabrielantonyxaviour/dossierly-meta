import { addDays, formatDay } from "../calendar";
import { taxDeliverySchema, type TaxDelivery } from "./types";

/** Delivery presumptions do not receive the §5 weekend shift; only the subsequent reply term does. */
export function resolveTaxDelivery(input: TaxDelivery) {
  const d = taxDeliverySchema.parse(input);
  if (d.kind === "not_collected") {
    const date = addDays(d.firstNoticeDate, 14);
    return { date, deemed: true, steps: [
      `The first awizo was left on ${formatDay(d.firstNoticeDate)}. The notice day is day 0.`,
      `Uncollected post counts as delivered at the end of day 14, ${formatDay(date)} ` +
        "(Ordynacja podatkowa art. 150 §1, §4). The delivery date is not shifted for weekends or holidays.",
    ], warnings: ["Awizo calculation assumes valid notices and no earlier collection. " +
      "The unshifted day-14 presumption is conservative; confirm delivery with the office or an adviser."] };
  }
  if (d.kind === "electronic_unopened") {
    const ade = d.channel === "e_doreczenia";
    const date = addDays(d.arrivalDate, ade ? 15 : 14);
    const channel = ade ? "e-Doręczenia" : "e-Urząd Skarbowy";
    return { date, deemed: true, steps: [
      `The unopened letter arrived in ${channel} on ${formatDay(d.arrivalDate)}.`,
      ade ? `Delivery is the day after 14 days: ${formatDay(date)} ` +
        "(art. 42 ust. 2 of the electronic delivery act; Ordynacja podatkowa art. 144a §2)."
        : `Delivery is the end of day 14: ${formatDay(date)} (art. 35e of the KAS act).`,
    ], warnings: ade ? [] : ["The e-Urząd Skarbowy day-14 rule is carried over from Duly's secondary-source " +
      "reading; confirm the delivery date in the account. An unspecified electronic channel uses this earlier rule."] };
  }
  const what = d.kind === "picked_up" ? "collected from the post office"
    : d.kind === "electronic_opened" ? "received electronically, as shown by the system receipt"
      : "handed over and signed for (including substitute delivery)";
  return { date: d.date, deemed: false, steps: [
    `The letter was ${what} on ${formatDay(d.date)}. That is the delivery date.`,
  ], warnings: [] as string[] };
}
