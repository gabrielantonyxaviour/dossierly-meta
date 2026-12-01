/*
 * The front door of every /api/assistant/* route: flag (off means 404 for everyone, before anything else), same
 * origin for writes, a signed-in account the flag lets in, then the person this request is for. Errors leave as
 * { error, code }, never a stack or a database message.
 */
import { ZodError } from "zod";
import { SAMPLE_USER_ID, requireUserState } from "../server/session";
import { requirePerson } from "../people/request";
import { getEnv, type Env } from "../server/env";
import { ApiError, jsonError } from "../server/http";
import { rateLimit } from "../server/ratelimit";
import { sameOrigin } from "../server/request";
import { assistantEnabled, assistantMode, guideEnabled } from "./flag";
import { ALLOWANCE, planOf, type AssistantPlan } from "./limits";
import type { ThreadDto } from "./schema";
import type { Thread } from "./store";

export interface AssistantCtx {
  env: Env;
  userId: string;
  accountId: string;
  personId: string;
  plan: AssistantPlan;
  sample: boolean;
  guide: boolean;
}

const notFound = () => new ApiError(404, "Not found", "not_found");

export async function assistantGate(req: Request, opts: { write: boolean }): Promise<AssistantCtx> {
  const env = getEnv();
  if (assistantMode(env) === "off") throw notFound();
  if (opts.write) sameOrigin(req, env);
  const state = await requireUserState(req);
  if (!(await assistantEnabled(env, { accountId: state.accountId }))) throw notFound();
  const person = await requirePerson(req);
  return {
    guide: await guideEnabled(env, state).catch(() => false),
    env, userId: person.userId, accountId: person.accountId, personId: person.personId,
    plan: planOf(person.plan.kind, !!person.plan.trial), sample: person.userId === SAMPLE_USER_ID,
  };
}

/** True while the account is under its per-minute burst limit. Threads have a looser one than turns. */
export async function withinBurst(ctx: AssistantCtx, kind: "turn" | "threads"): Promise<boolean> {
  const limit = kind === "turn" ? ALLOWANCE[ctx.plan].burstPerMinute : 120;
  return (await rateLimit(ctx.env, ctx.accountId, kind === "turn" ? "assistant" : "assistant_threads", limit, 60)).ok;
}

const NO_STORE = { "cache-control": "no-store" };

export function assistantError(e: unknown): Response {
  if (e instanceof ZodError) return jsonError(400, "Invalid request", "invalid", NO_STORE);
  if (e instanceof ApiError) return jsonError(e.status, e.message, e.code, NO_STORE);
  return jsonError(500, "Something went wrong on our side", "internal", NO_STORE);
}

export const json = (data: unknown, status = 200) => Response.json(data, { status, headers: NO_STORE });

export function toThreadDto(t: Thread): ThreadDto {
  return {
    id: t.id,
    title: t.title,
    pinned: t.pinned,
    origin: t.origin,
    originPage: t.originPage,
    updatedAt: t.updatedAt,
  };
}

/** The shared sample case's Durable Object is shared by every visitor, so chats there are never saved. */
export const sampleThread = (origin: "page" | "sheet"): ThreadDto =>
  ({ id: "sample", title: "", pinned: false, origin, originPage: null, updatedAt: new Date().toISOString() });
