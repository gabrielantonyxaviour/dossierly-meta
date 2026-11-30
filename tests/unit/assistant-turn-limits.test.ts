import "./assistant-nolive";
import { describe, expect, it } from "vitest";
import { chatClient } from "@/lib/assistant/chat-client";
import { questionsLeft } from "@/lib/assistant/allowance";
import { boundaryReply, resolverFor } from "@/lib/assistant/fixed-lines";
import type { TurnError } from "@/lib/assistant/turn";
import { baseInput, deps, say, scripted } from "./assistant-fixtures";
import { failure, go, setup } from "./assistant-turn-helpers";

describe("advice questions, allowance, budget and the kill switch", () => {
  it.each([
    ["Should I appeal?", "en"],
    ["क्या मुझे अपील करनी चाहिए?", "hi"],
    ["Чи варто мені подавати апеляцію?", "uk"],
    ["நான் மேல்முறையீடு செய்ய வேண்டுமா?", "ta"],
  ] as const)(
    "%s gets the boundary line and the three things Mila can do, with no model call and no allowance spent",
    async (text, language) => {
      const { env, account } = await setup();
      const p = scripted([() => say("never reached")]);
      const { final } = await go(deps(env, account, account, { fetch: p.fetch, plan: "free" }), baseInput({ text }));
      expect(p.calls).toHaveLength(0);
      expect(final.text.split("\n")).toHaveLength(4);
      expect(final.text).toBe(boundaryReply(resolverFor(language)));
      expect(final.left_today).toBe(10);
    },
  );

  it("counts successful questions and refunds failures", async () => {
    const { env, account } = await setup();
    const ok = scripted([() => say("The letter asks for a passport copy.")]);
    const d = deps(env, account, account, { fetch: ok.fetch, plan: "free" });
    expect((await go(d)).final.left_today).toBe(9);
    const broken = scripted([
      () => {
        throw new Error("provider down");
      },
    ]);
    const failed = await failure(go({ ...d, fetch: async () => new Response("no", { status: 500 }) }));
    expect(failed.code).toBe("model_error");
    expect(broken.calls).toHaveLength(0);
    expect(await questionsLeft(env, account, "free")).toBe(9);
    for (let i = 0; i < 9; i++) await go(d);
    const limit = await failure(go(d));
    expect(limit).toMatchObject({ code: "daily_limit", leftToday: 0 });
    expect(ok.calls).toHaveLength(10);
  });

  it("checks budget and kill switch before calling the provider", async () => {
    const tight = await setup({ MODEL_DAILY_USD_CAP: "0.000001" });
    const p = scripted([() => say("hi")]);
    expect(await failure(go(deps(tight.env, tight.account, tight.account, { fetch: p.fetch })))).toMatchObject({
      code: "over_budget",
    });
    expect(p.calls).toHaveLength(0);
    expect(await questionsLeft(tight.env, tight.account, "one_case")).toBe(60);

    const off = await setup({ MODELS_DISABLED: "1" });
    expect(await failure(go(deps(off.env, off.account, off.account, { fetch: p.fetch })))).toMatchObject({
      code: "models_disabled",
    });
    expect(p.calls).toHaveLength(0);
  });

  it("holds the assistant's own spend cap apart from the global one", async () => {
    const { env, account } = await setup({ ASSISTANT_DAILY_USD_CAP: "0.000001" });
    const p = scripted([() => say("hi")]);
    expect(await failure(go(deps(env, account, account, { fetch: p.fetch })))).toMatchObject({ code: "over_budget" });
    const global = await env.DB.prepare(
      "SELECT spent_micro FROM budgets WHERE kind = 'model_usd' AND scope = 'global'",
    ).first<{ spent_micro: number }>();
    expect(global?.spent_micro ?? 0).toBe(0);
  });
});

describe("one chat, one turn at a time", () => {
  it("a second turn that read the same chat version fails and costs the person no question", async () => {
    const { env, account } = await setup();
    const chat = chatClient(account, env);
    const t = await chat.create({ origin: "sheet", originPage: null });
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    let arrived = 0;
    const p = scripted([
      async () => {
        arrived++;
        await gate;
        return say("The letter asks for a passport copy.");
      },
    ]);
    const d = deps(env, account, account, { fetch: p.fetch });
    const both = Promise.allSettled([
      go(d, baseInput({ thread_id: t.id })),
      go(d, baseInput({ thread_id: t.id, text: "And the deadline?" })),
    ]);
    for (let i = 0; i < 100 && arrived < 2; i++) await new Promise((r) => setTimeout(r, 5));
    release();
    const [a, b] = await both;
    const outcomes = [a, b].map((r) => (r.status === "fulfilled" ? "ok" : (r.reason as TurnError).code));
    expect(outcomes.sort()).toEqual(["ok", "thread_busy"]);
    expect((await chat.messages(t.id)).messages).toHaveLength(2);
    expect(await questionsLeft(env, account, "one_case")).toBe(59);
  });

  it("an unknown chat id is not_in_case, and no model call is made", async () => {
    const { env, account } = await setup();
    const p = scripted([() => say("hi")]);
    expect(
      await failure(go(deps(env, account, account, { fetch: p.fetch }), baseInput({ thread_id: "th_forged" }))),
    ).toMatchObject({ code: "not_in_case", message: "That chat is not in this case." });
    expect(p.calls).toHaveLength(0);
  });

  it("the shared sample case saves nothing", async () => {
    const { env, account } = await setup();
    const p = scripted([() => say("The letter asks for a passport copy.")]);
    const { final } = await go(deps(env, account, account, { fetch: p.fetch, sample: true }));
    expect(final).toMatchObject({ thread_id: "sample", message_ids: [] });
    expect(await chatClient(account, env).list()).toEqual([]);
  });
});

describe("no Meta, ever", () => {
  it("a turn cannot be routed to Meta, even by config: the gate refuses before any request", async () => {
    const { env, account } = await setup({
      MODEL_AGENT_USER_PROVIDER: "meta",
      MODEL_AGENT_USER_MODEL: "muse-spark-1.3",
      MODEL_API_KEY: "meta-key",
    });
    const p = scripted([() => say("hi")]);
    const err = await failure(go(deps(env, account, account, { fetch: p.fetch })));
    expect(err.code).toBe("model_error");
    expect(p.urls).toEqual([]);
    expect(await questionsLeft(env, account, "one_case")).toBe(60);
  });
});
