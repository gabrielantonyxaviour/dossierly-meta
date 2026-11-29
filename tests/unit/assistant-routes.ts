import { vi } from "vitest";
import * as environment from "@/lib/server/env";
import { freshLocalEnv } from "@/lib/server/local";
import { createAccountUser, sessionCookie } from "@/lib/server/session";
import { HOUSEHOLD_PEOPLE } from "@/lib/billing/plans";
import { addPerson } from "@/lib/people/store";
import { caseKey } from "@/lib/people/identity";
import type { Env } from "@/lib/server/env";
import { seedCase, scripted } from "./assistant-fixtures";

export interface World {
  env: Env;
  a: string;
  b: string;
  cookieA: string;
  cookieB: string;
  /** A's second person. */
  p1: string;
}

/** Two accounts on one local environment; A holds a household plan with one more person. */
export async function world(over: Record<string, unknown> = {}): Promise<World> {
  const env = freshLocalEnv({ ANTHROPIC_API_KEY: "test-key", ASSISTANT_MODE: "on", ...over } as never);
  vi.spyOn(environment, "getEnv").mockReturnValue(env);
  const a = `u_${crypto.randomUUID()}`;
  const b = `u_${crypto.randomUUID()}`;
  await Promise.all([createAccountUser(env, a, "device"), createAccountUser(env, b, "device")]);
  await env.DB.prepare(`INSERT INTO entitlements (id,user_id,purchase_id,plan,people_limit,starts_at,expires_at)
    VALUES ('t',?,'t','household_year',?,0,?)`).bind(a, HOUSEHOLD_PEOPLE, Date.now() + 86_400_000).run();
  const p1 = (
    await addPerson(env, a, { name: "Olena Marchuk", relation: "client", permitType: "temporary_residence_work" })
  ).id;
  await seedCase(env, a);
  await seedCase(env, caseKey(a, p1));
  return {
    env, a, b, p1,
    cookieA: (await sessionCookie(a, env)).split(";")[0]!, cookieB: (await sessionCookie(b, env)).split(";")[0]!,
  };
}

export const req = (path: string, cookie: string, method = "GET", body?: unknown, person?: string) =>
  new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      cookie,
      origin: "http://localhost:3000",
      "content-type": "application/json",
      ...(person ? { "x-dossierly-person": person } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export type SseEvent = { event: string; data: Record<string, unknown> };
export async function sse(res: Response): Promise<SseEvent[]> {
  return (await res.text()).split("\n\n").filter(Boolean).map((chunk) => {
    const event = /^event: (.+)$/m.exec(chunk)![1]!;
    return { event, data: JSON.parse(/^data: (.+)$/m.exec(chunk)![1]!) as Record<string, unknown> };
  });
}

/** Routes the global fetch (what the real routes use) to a scripted provider. */
export const provide = (steps: Parameters<typeof scripted>[0]) => {
  const p = scripted(steps);
  vi.stubGlobal("fetch", p.fetch);
  return p;
};
