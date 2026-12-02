import { adminRoute } from "@/lib/admin/route";
import { umamiReport } from "@/lib/admin/umami";
import { ApiError } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export const GET = (req: Request) =>
  adminRoute(req, null, async (env) => {
    const days = Number(new URL(req.url).searchParams.get("days") ?? 30);
    if (![7, 30, 90].includes(days)) throw new ApiError(400, "days must be 7, 30 or 90", "invalid_days");
    try {
      return await umamiReport(env, days);
    } catch {
      throw new ApiError(502, "Analytics could not be reached. Try again in a minute.", "analytics_unavailable");
    }
  });
