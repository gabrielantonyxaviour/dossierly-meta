import { adminRoute } from "@/lib/admin/route";
import { getSettings, settingsPatch, updateSettings } from "@/lib/admin/settings";

export const dynamic = "force-dynamic";
export const GET = (req: Request) => adminRoute(req, null, getSettings);
export const POST = (req: Request) =>
  adminRoute(req, settingsPatch, (env, admin, patch) => updateSettings(env, admin.email, patch));
