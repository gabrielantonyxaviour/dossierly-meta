import { adminRoute } from "@/lib/admin/route";
import { listThreads, statusFilter } from "@/lib/support-chat/admin";

export const dynamic = "force-dynamic";
export const GET = (req: Request) => adminRoute(req, null, env =>
  listThreads(env, statusFilter.parse(new URL(req.url).searchParams.get("status") ?? "all")));
