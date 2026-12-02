import { adminRoute } from "@/lib/admin/route";
import { getUsage, usageDays } from "@/lib/admin/usage";

export const dynamic = "force-dynamic";
export const GET = (req: Request) => adminRoute(req, null, env =>
  getUsage(env, usageDays.parse(new URL(req.url).searchParams.get("days") ?? "30")));
