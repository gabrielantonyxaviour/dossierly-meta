import { readLetter } from "@/lib/features/letters";
import { handle } from "@/lib/features/route";
import { LettersReadRequestSchema } from "@/lib/schemas";
import { checkReadAllowance, countRead, letterFingerprint } from "@/lib/billing/letter-reads";
import { loadUserState } from "@/lib/server/session";
import { ApiError } from "@/lib/server/http";

export const maxDuration = 60;

/**
 * Free accounts read FREE_LETTERS letters over their lifetime; a live One case or Household year
 * (and judge plans) is unlimited; the SAMPLE case is exempt. Nothing is spent on an unreadable photo.
 */
export async function POST(request: Request) {
  return handle(request, LettersReadRequestSchema, async (ctx, input, userId) => {
    // The shared SAMPLE case is a demo for every visitor; the daily model budget caps its cost.
    const state = await loadUserState(ctx.env, userId);
    if (!state) throw new ApiError(401, "No active session", "no_session");
    if (state.activeCase === "sample") return readLetter(ctx, input);
    const fingerprint = await letterFingerprint(state.accountId, input.pages);
    await checkReadAllowance(ctx.env, state, fingerprint);
    const result = await readLetter(ctx, input);
    if (result.letter.readable) await countRead(ctx.env, state, fingerprint);
    return result;
  });
}
