import { z } from "zod";
import { parseIsoDate } from "../calendar";
import { storedDeliverySchema } from "./evidence";
import { electronicChannelSchema, taxDateSchema } from "./types";

const defaultZone = "Europe/Warsaw";
export const packTimeZone = z.string().max(100).regex(/^[A-Za-z]/).refine((timeZone) => {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone });
    return true;
  } catch {
    return false;
  }
}).catch(defaultZone);

export function generatedTime(instant: string, timeZone: string = defaultZone) {
  const formatter = new Intl.DateTimeFormat("en-GB", { timeZone, dateStyle: "medium", timeStyle: "short" });
  return `${formatter.format(new Date(instant))} (${timeZone})`;
}

// Earlier receipt forms used these three names before tax-specific receipts were introduced.
export const packDeliverySchema = z.union([
  storedDeliverySchema,
  z.object({ kind: z.literal("delivered"), date: taxDateSchema }),
  z.object({ kind: z.literal("notice"), firstNoticeDate: taxDateSchema }),
  z.object({ kind: z.literal("electronic"), date: taxDateSchema, channel: electronicChannelSchema.optional() }),
]);

const date = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", dateStyle: "medium" });
export function describeDelivery(receipt: z.infer<typeof packDeliverySchema>) {
  const day = date.format(parseIsoDate("arrivalDate" in receipt ? receipt.arrivalDate
    : "firstNoticeDate" in receipt ? receipt.firstNoticeDate : receipt.date));
  const channel = "channel" in receipt ? receipt.channel : undefined;
  const where = channel === "e_urzad_skarbowy" ? "in e-Urząd Skarbowy"
    : channel === "e_doreczenia" ? "in e-Doręczenia" : "electronically";
  switch (receipt.kind) {
    case "signed": return `Signed for on ${day}`;
    case "delivered": return `Delivered on ${day}`;
    case "picked_up": return `Collected from the post office on ${day}`;
    case "notice":
    case "not_collected": return `Uncollected post, first collection notice left on ${day}`;
    case "electronic": return `Received ${where} on ${day}`;
    case "electronic_opened": return `Opened ${where} on ${day}`;
    case "electronic_unopened": return `Arrived ${where} on ${day} and remained unopened`;
  }
}
