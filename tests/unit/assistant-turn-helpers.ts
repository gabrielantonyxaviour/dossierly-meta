import "./assistant-nolive";
import type { StageEvent } from "@/lib/assistant/schema";
import { runTurn, type TurnError } from "@/lib/assistant/turn";
import { freshLocalEnv } from "@/lib/server/local";
import { baseInput, deps, seedCase } from "./assistant-fixtures";

const KEYS = { ANTHROPIC_API_KEY: "test-key", ASSISTANT_MODE: "on" };
let n = 0;
export async function setup(over: Record<string, unknown> = {}) {
  const env = freshLocalEnv({ ...KEYS, ...over } as never);
  const account = `u_turn_${++n}`;
  await env.DB.prepare("INSERT INTO users (id, created_at, account_kind) VALUES (?, 1, 'device')")
    .bind(account)
    .run();
  await seedCase(env, account);
  return { env, account };
}
export const go = (d: ReturnType<typeof deps>, input = baseInput()) => {
  const stages: StageEvent[] = [];
  return runTurn(d, input, (s) => stages.push(s)).then((final) => ({ final, stages }));
};
export const failure = (p: Promise<unknown>) =>
  p.then(
    () => {
      throw new Error("expected the turn to fail");
    },
    (e: unknown) => e as TurnError,
  );
