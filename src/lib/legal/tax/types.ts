import { z } from "zod";
import { parseIsoDate } from "../calendar";
import type { CitedDeadline } from "../../look/types";

export const taxDateSchema = z.string().refine((value) => {
  try { parseIsoDate(value); return true; } catch { return false; }
}, "Expected a real YYYY-MM-DD calendar date");

export const electronicChannelSchema = z.enum(["e_urzad_skarbowy", "e_doreczenia"]);
export const taxDeliverySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("signed"), date: taxDateSchema }),
  z.object({ kind: z.literal("picked_up"), date: taxDateSchema }),
  z.object({ kind: z.literal("not_collected"), firstNoticeDate: taxDateSchema }),
  z.object({ kind: z.literal("electronic_opened"), date: taxDateSchema,
    channel: electronicChannelSchema.optional() }),
  z.object({ kind: z.literal("electronic_unopened"), arrivalDate: taxDateSchema,
    channel: electronicChannelSchema.optional() }),
]);
export type TaxDelivery = z.infer<typeof taxDeliverySchema>;
export type TaxDeadlineStart = TaxDelivery | { kind: "letter_date"; date: string };

export interface TaxDeadlineInput {
  start?: TaxDeadlineStart | null;
  period?: { amount: number; unit: "days" | "weeks" | "months" } | null;
  fixedDate?: string | null;
  quote?: string;
  letterDate?: string | null;
  /** Explicit caller-supplied date. No clock is read by this pure engine. */
  today?: string;
}

export interface TaxDeadlineResult extends Omit<CitedDeadline, "dueDate" | "startDate"> {
  dueDate: string | null;
  startDate: string | null;
  deliveryDate: string | null;
  daysLeft: number | null;
  warnings: string[];
  postingRule: string;
}
