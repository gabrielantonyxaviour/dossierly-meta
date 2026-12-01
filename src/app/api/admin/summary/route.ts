import { listAudit } from "@/lib/admin/audit";
import { listPromos } from "@/lib/admin/promos";
import { adminRoute } from "@/lib/admin/route";
import { listWhitelist } from "@/lib/admin/whitelist";
import { listTrialOffers } from "@/lib/billing/trials";

export const dynamic = "force-dynamic";

export const GET = (req: Request) =>
  adminRoute(req, null, async (env) => ({ whitelist: await listWhitelist(env), promos: await listPromos(env), trials: await listTrialOffers(env), audit: await listAudit(env, 100) }));
