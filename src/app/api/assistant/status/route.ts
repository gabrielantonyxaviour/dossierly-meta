import { questionsLeft } from "@/lib/assistant/allowance";
import { assistantError, assistantGate, json } from "@/lib/assistant/route";

export const dynamic = "force-dynamic";

/** Whether Mila is on for this account, how many questions are left today, and whether this is the sample case. */
export async function GET(req: Request) {
  try {
    const ctx = await assistantGate(req, { write: false });
    return json({ enabled: true, leftToday: await questionsLeft(ctx.env, ctx.accountId, ctx.plan).catch(() => null), sample: ctx.sample });
  } catch (e) {
    return assistantError(e);
  }
}
