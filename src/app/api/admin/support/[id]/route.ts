import { adminRoute } from "@/lib/admin/route";
import { changeThread, supportAction, threadDetail } from "@/lib/support-chat/admin";
import { threadId } from "@/lib/support-chat/user";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
export const GET = (req: Request, ctx: Context) => adminRoute(req, null, async (env, admin) =>
  threadDetail(env, admin.email, threadId.parse((await ctx.params).id)));
export const POST = (req: Request, ctx: Context) => adminRoute(req, supportAction, async (env, admin, input) =>
  changeThread(env, admin.email, threadId.parse((await ctx.params).id), input));
