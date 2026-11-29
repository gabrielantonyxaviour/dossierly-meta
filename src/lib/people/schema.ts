import { z } from "zod";
import { PERMIT_TYPES, type PermitType } from "@/lib/case/types";
import { relationSchema, type Relation } from "./identity";

export const newPerson = z.object({
  name: z.string().trim().min(1).max(120),
  relation: relationSchema,
  permitType: z.enum(PERMIT_TYPES).optional(),
}).strict();
export const editPerson = newPerson.omit({ permitType: true }).partial()
  .refine(input => input.name !== undefined || input.relation !== undefined);
export type PersonInput = z.infer<typeof newPerson>;
export type PersonRow = {
  id: string;
  name: string | null;
  relation: Relation;
  permit_type: PermitType | null;
  seeded: number;
};
