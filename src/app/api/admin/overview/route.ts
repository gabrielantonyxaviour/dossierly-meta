import { getOverview } from "@/lib/admin/overview";
import { adminRoute } from "@/lib/admin/route";

export const dynamic = "force-dynamic";
export const GET = (req: Request) => adminRoute(req, null, env => getOverview(env));
