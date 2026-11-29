import { warsawToday } from "@/lib/case/next-step";
import { profilePatchSchema } from "@/lib/case/types";
import { withCase } from "@/lib/case/route";
import { matchPlannerIds } from "@/lib/people/planner-ids";
import { syncHouseholdPeople } from "@/lib/people/profile-household";
import { planResidenceAction, residenceActionSchema } from "@/lib/residence/actions";

export const dynamic = "force-dynamic";

export const POST = (req: Request) =>
  withCase(req, async (c, ctx) => {
    const action = residenceActionSchema.parse(await ctx.body());
    if (action.action !== "household") return c.applyResidenceAction(action);
    const snap = await c.snapshot();
    const prior = snap.profile.household ?? [];
    await matchPlannerIds(ctx.userId, prior, action.members);
    const plan = planResidenceAction(snap, action, warsawToday());
    const members = profilePatchSchema.parse(plan.profile).household ?? [];
    await syncHouseholdPeople(ctx, prior, members);
    return c.applyResidenceAction(action);
  });
