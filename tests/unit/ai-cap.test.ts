import "./assistant-nolive";
import { expect, it } from "vitest";
import { updateSettings } from "@/lib/admin/settings";
import { turnMeter } from "@/lib/assistant/spend";
import { USER_CAP_MESSAGE } from "@/lib/assistant/monthly-cap";
import { TURN } from "@/lib/assistant/limits";
import { estimateChatUsd } from "@/lib/model/meter";
import { resolveRole } from "@/lib/model/roles";
import { deps, say, scripted } from "./assistant-fixtures";
import { failure, go, setup } from "./assistant-turn-helpers";

it("checks all current-month runs before the provider, and applies changed settings on the next turn", async () => {
  const { env, account } = await setup();
  const p = scripted([() => say("We can read the appointment letter.")]);
  const d = deps(env, account, account, { plan: "free", fetch: p.fetch });
  await env.DB.prepare(`INSERT INTO runs (id, user_id, ts, feature, model, ms, cost_micro, ran_on)
    VALUES ('old', ?, 1, 'letter', 'sonnet', 10, 9000000, 'cloud'),
           ('current', ?, ?, 'letter', 'sonnet', 10, 500000, 'cloud')`).bind(account, account, Date.now()).run();
  expect(await failure(go(d))).toMatchObject({ code: "user_cap", message: USER_CAP_MESSAGE, status: 429 });
  expect(p.calls).toHaveLength(0);
  await updateSettings(env, "support@example.org", { aiCapsUsdPerMonth: { free: 1 } });
  expect((await go(d)).final.text).toBeTruthy();
  expect(p.calls).toHaveLength(1);
});

it("counts unsettled receipts between rounds and attributes shared sample use to the visitor", async () => {
  const { env, account } = await setup();
  const messages = [{ role: "user" as const, content: "Please read the letter" }];
  const p = scripted([() => say("Yes")]);
  const model = resolveRole("agent", env, "user", "assistant_turn").model;
  const estimate = estimateChatUsd(model, { messages, tools: [] }, TURN.maxOutputTokens);
  await updateSettings(env, "support@example.org", { aiCapsUsdPerMonth: { free: estimate + 0.000001 } });
  const meter = turnMeter(env, "sample-arjun", undefined, p.fetch, { accountId: account, plan: "free" });
  await meter.call(messages, []);
  await expect(meter.call(messages, [])).rejects.toMatchObject({ code: "user_cap" });
  expect(p.calls).toHaveLength(1);
  await meter.close(false);
  expect(await env.DB.prepare("SELECT user_id AS id, provider FROM runs").first())
    .toEqual({ id: account, provider: "anthropic" });
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM assistant_spend_holds").first()).toEqual({ n: 0 });
});

it("serializes concurrent reservations for one account and returns a cancelled turn's hold", async () => {
  const { env, account } = await setup();
  const messages = [{ role: "user" as const, content: "What do I bring?" }];
  const model = resolveRole("agent", env, "user", "assistant_turn").model;
  const cap = estimateChatUsd(model, { messages, tools: [] }, TURN.maxOutputTokens);
  await updateSettings(env, "support@example.org", { aiCapsUsdPerMonth: { free: cap } });
  let started!: () => void, release!: () => void;
  const arrived = new Promise<void>(resolve => { started = resolve; });
  const wait = new Promise<void>(resolve => { release = resolve; });
  const p = scripted([async () => { started(); await wait; return say("Your passport."); }]);
  const first = turnMeter(env, account, undefined, p.fetch);
  const second = turnMeter(env, account, undefined, p.fetch);
  const running = first.call(messages, []);
  await arrived;
  try {
    await expect(second.call(messages, [])).rejects.toMatchObject({ code: "user_cap", status: 429 });
    expect(p.calls).toHaveLength(1);
  } finally { release(); await running; await first.close(true); }
  await second.call(messages, []);
  await second.close(false);
  expect(p.calls).toHaveLength(2);
});
