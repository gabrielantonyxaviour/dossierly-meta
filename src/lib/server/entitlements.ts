import { activeEntitlement, legacyPass, type Active } from "@/lib/billing/store";
import { FREE_LETTERS, type PlanKind } from "@/lib/billing/plans";
import { TRIAL_LETTERS } from "@/lib/billing/trials";
import type { Env } from "./env";
import { ApiError } from "./http";
import { removePerson } from "@/lib/account/remove-person";
import { importHousehold } from "@/lib/people/backfill";
import { HOLDER } from "@/lib/people/identity";
import { addPerson } from "@/lib/people/store";
import { displayName, householdCases } from "@/lib/people/summary";

export const LETTER_LIMIT_MESSAGE = `You have used your ${FREE_LETTERS} free letters. Choose One case or Household year to read more.`;
export const TRIAL_LETTER_MESSAGE = `Your free trial covers ${TRIAL_LETTERS} letters. Choose One case or Household year to read more.`;

/** The plan that applies to an account right now. Expired and revoked grants fall back to free. */
export async function resolvePlan(env: Env, accountId: string, now = Date.now()): Promise<{ kind: PlanKind; expiresAt: number | null; peopleLimit: number; trial: boolean }> {
  const a: Active | null = (await activeEntitlement(env, accountId, now)) ?? (await legacyPass(env, accountId, now));
  if (!a) return { kind: "free", expiresAt: null, peopleLimit: 1, trial: false };
  return { kind: a.plan, expiresAt: a.expiresAt === Number.MAX_SAFE_INTEGER ? null : a.expiresAt, peopleLimit: a.peopleLimit, trial: !!a.trial };
}

/** Free accounts read FREE_LETTERS letters over their lifetime; a trial TRIAL_LETTERS; any live paid plan is unlimited. */
export function letterAllowed(plan: { kind: string; trial?: boolean }, lettersUsed: number): boolean {
  if (plan.kind === "free") return lettersUsed < FREE_LETTERS;
  return !plan.trial || lettersUsed < TRIAL_LETTERS;
}

/** Throws 402 `payment_required` when the free allowance is used up and no paid plan is live. */
export async function assertCanReadLetter(env: Env, accountId: string, lettersUsed: number): Promise<void> {
  const plan = await resolvePlan(env, accountId);
  if (letterAllowed(plan, lettersUsed)) return;
  throw new ApiError(402, plan.trial ? TRIAL_LETTER_MESSAGE : LETTER_LIMIT_MESSAGE, "payment_required");
}

export type Member = { id: string; name: string };

export async function listMembers(env: Env, holderId: string): Promise<Member[]> {
  const cases = await householdCases(env, holderId);
  return cases.filter(({ row }) => row.id !== HOLDER)
    .map(({ row, snapshot }) => ({ id: row.id, name: displayName(row, snapshot) }));
}

export async function addMember(env: Env, holderId: string, name: string): Promise<Member> {
  const row = await addPerson(env, holderId, { name, relation: "friend" });
  return { id: row.id, name };
}

export async function removeMember(env: Env, holderId: string, memberId: string): Promise<boolean> {
  await importHousehold(env, holderId);
  try {
    await removePerson(env, holderId, memberId);
    return true;
  } catch (err) {
    if (err instanceof ApiError && err.code === "not_your_person") return false;
    throw err;
  }
}
