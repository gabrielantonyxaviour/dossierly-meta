import { z } from "zod";

export const HOLDER = "me";
export const personIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const relationSchema = z.enum(["self", "spouse", "child", "parent", "friend", "client"]);
export type Relation = z.infer<typeof relationSchema>;

/** Account ids and public person ids exclude '~'. The holder retains the original Durable Object and blob keys. */
export function caseKey(accountId: string, personId: string = HOLDER) {
  return personId === HOLDER ? accountId : `${accountId}~${personId}`;
}

export function splitCaseKey(key: string) {
  const [accountId, personId = HOLDER] = key.split("~");
  return { accountId, personId };
}
