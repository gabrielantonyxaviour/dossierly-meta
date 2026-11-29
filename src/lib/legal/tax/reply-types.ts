import { z } from "zod";
import { taxDateSchema } from "./types";

const text = (max: number) => z.string().trim().max(max);
export const enclosureSchema = z.object({
  title: text(300).min(1), titlePl: text(300).optional(),
  pages: z.number().int().min(1).max(10000).nullish(),
});
export const coverInputSchema = z.object({
  office: text(300).nullable(), caseReference: text(300).nullable(),
  letterDate: taxDateSchema.nullable(), letterTypePl: text(200).nullable(),
  years: z.array(z.number().int().min(1900).max(9999)).max(100),
  names: z.array(text(160).min(1)).max(2), address: text(500), city: text(160), today: taxDateSchema,
  enclosures: z.array(enclosureSchema).max(100),
  actions: z.array(text(600).min(1)).max(100).optional(),
  channel: z.enum(["post", "e_urzad", "in_person"]), replyToRequest: z.boolean(),
});
export type CoverInput = z.infer<typeof coverInputSchema>;
export type Enclosure = z.infer<typeof enclosureSchema>;
