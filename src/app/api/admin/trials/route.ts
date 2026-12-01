import { adminRoute } from "@/lib/admin/route";
import { createTrialOffer, removeTrialOffer, trialIdInput, trialOfferInput } from "@/lib/billing/trials";

export const dynamic = "force-dynamic";

/** Give a 3-day trial to one email, or create a share link. */
export const POST = (req: Request) => adminRoute(req, trialOfferInput, (env, admin, input) => createTrialOffer(env, admin.email, input));

/** Remove an email trial, or switch a link off. Trials already running keep going. */
export const DELETE = (req: Request) => adminRoute(req, trialIdInput, (env, admin, input) => removeTrialOffer(env, admin.email, input.id));
