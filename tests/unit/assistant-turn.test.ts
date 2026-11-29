import "./assistant-nolive";
import { describe, expect, it } from "vitest";
import { chatClient } from "@/lib/assistant/chat-client";
import { questionsLeft } from "@/lib/assistant/allowance";
import { TURN } from "@/lib/assistant/limits";
import { finalEventSchema, type StageEvent } from "@/lib/assistant/schema";
import { runTurn, TurnError } from "@/lib/assistant/turn";
import { freshLocalEnv } from "@/lib/server/local";
import { ADDRESS, baseInput, CASE_NO, deps, NAME, PESEL, say, scripted, seedCase, tagOf, callTools } from "./assistant-fixtures";

const KEYS = { ANTHROPIC_API_KEY: "test-key", ASSISTANT_MODE: "on" };
let n = 0;
async function setup(over: Record<string, unknown> = {}) {
  const env = freshLocalEnv({ ...KEYS, ...over } as never);
  const account = `u_turn_${++n}`;
  await env.DB.prepare("INSERT INTO users (id, created_at, account_kind) VALUES (?, 1, 'device')").bind(account).run();
  await seedCase(env, account);
  return { env, account };
}
const go = (d: ReturnType<typeof deps>, input = baseInput()) => {
  const stages: StageEvent[] = [];
  return runTurn(d, input, (s) => stages.push(s)).then((final) => ({ final, stages }));
};
const failure = (p: Promise<unknown>) => p.then(() => { throw new Error("expected the turn to fail"); }, (e: unknown) => e as TurnError);

describe("what Claude receives", () => {
  it("is placeholders, never the name, PESEL, address or case number, and the reply restores them", async () => {
    const { env, account } = await setup();
    const p = scripted([(body) => say(`Hello [NAME_1]. The letter's reference is [CASE_1] and it is due {{date:${tagOf(body, "2026-12-14")}}}.`)]);
    const { final } = await go(deps(env, account, account, { fetch: p.fetch }),
      baseInput({ text: `I am ${NAME}, PESEL ${PESEL}, living at ${ADDRESS}. What does the letter ${CASE_NO} want?` }));
    const sent = JSON.stringify(p.calls);
    for (const secret of [NAME, "Arjun", "Raman", PESEL, CASE_NO, "Marszałkowska 10/12"]) expect(sent, secret).not.toContain(secret);
    expect(sent).toMatch(/\[NAME_\d\]/);
    expect(sent).toMatch(/\[PESEL_\d\]/);
    expect(final.text).toContain(`Hello ${NAME}.`);
    expect(final.text).toContain(CASE_NO);
    expect(final.text).toContain("14 December 2026");
    expect(p.urls.every((u) => new URL(u).host === "api.anthropic.com")).toBe(true);
  });

  it("asks Claude Haiku 5.5 with thinking off, and records one run for the feature 'assistant'", async () => {
    const { env, account } = await setup();
    const p = scripted([() => say("The letter asks for your passport copy.")]);
    await go(deps(env, account, account, { fetch: p.fetch }));
    expect(p.calls[0]).toMatchObject({ model: "claude-haiku-5-5", thinking: { type: "disabled" } });
    const run = await env.DB.prepare("SELECT feature, model, tokens_in, cost_micro FROM runs").all();
    expect(run.results).toEqual([expect.objectContaining({ feature: "assistant", model: "claude-haiku-5-5", tokens_in: 1200 })]);
    const row = run.results[0] as { cost_micro: number };
    expect(row.cost_micro).toBeGreaterThan(0);
    expect(row.cost_micro).toBeLessThan(4000);
  });

  it("history comes from the saved chat, never from the request", async () => {
    const { env, account } = await setup();
    const chat = chatClient(account, env);
    const t = await chat.create({ origin: "sheet", originPage: null });
    await chat.appendTurn(t.id, t.version, { text: "Earlier I asked about the zebra clause" }, { text: "The zebra clause is not in your case." });
    const p = scripted([() => say("Noted.")]);
    const { final } = await go(deps(env, account, account, { fetch: p.fetch }), baseInput({ thread_id: t.id, text: "And now?" }));
    const body = JSON.stringify(p.calls[0]!.messages);
    expect(body).toContain("zebra clause");
    expect(p.calls[0]!.messages.at(-1)).toMatchObject({ role: "user" });
    const saved = await chat.messages(t.id);
    expect(saved.messages.map((m) => m.text)).toEqual([
      "Earlier I asked about the zebra clause", "The zebra clause is not in your case.", "And now?", "Noted.",
    ]);
    expect(final.thread_id).toBe(t.id);
    expect(final.message_ids).toHaveLength(2);
  });
});

describe("tools, blocks and the ledger", () => {
  it("reads a letter, writes dates as tokens, and gets a countdown, a law quote and a letter card from the ledger", async () => {
    const { env, account } = await setup();
    const p = scripted([
      () => callTools([["get_letter", { document_id: "doc_sum" }], ["quote_article", { act: "KPA", article: "57", paragraph: "1" }]]),
      (body) => say(`The office wants a passport copy. Reply by {{date:${tagOf(body, "2026-12-14")}}}, {{days:${tagOf(body, "2026-12-14")}}}, as {{law:kpa57.1}} counts days.`),
    ]);
    const { final, stages } = await go(deps(env, account, account, { fetch: p.fetch }));
    expect(final.text).toBe("The office wants a passport copy. Reply by 14 December 2026, in 14 days, as KPA art. 57 §1 counts days.");
    expect(final.blocks).toEqual([
      { type: "countdown", deadlineId: "ddl_sum", title: "Reply to the summons", dueDate: "2026-12-14", daysLeft: 14,
        article: { label: "KPA art. 57 §1, art. 64 §2", url: "https://api.sejm.gov.pl/eli/acts/DU/2025/1691/text.pdf" } },
      expect.objectContaining({ type: "law_quote", act: "KPA", article: "57", paragraph: "1", text: expect.stringContaining("Jeżeli początkiem terminu") }),
      { type: "letter", documentId: "doc_sum", from: "Mazowiecki Urząd Wojewódzki", dated: "2026-11-10", reference: CASE_NO },
    ]);
    expect(finalEventSchema.safeParse(final).success).toBe(true);
    expect(stages.map((s) => s.key)).toEqual(["stage.reading_case", "stage.reading_letter", "stage.quoting", "stage.checking"]);
    expect(final.suggestions).toBeUndefined();
    expect(JSON.stringify(p.calls[1]!.messages)).not.toContain(CASE_NO);
  });

  it("removes a date the model made up and says why, in the reader's language where the messages have one", async () => {
    const { env, account } = await setup();
    const p = scripted([() => say("Your deadline is 3 January 2027. The letter asks for your passport copy.")]);
    const { final } = await go(deps(env, account, account, { fetch: p.fetch }));
    expect(final.text).toBe("The letter asks for your passport copy.\nI can only give dates counted from your letters.");
    expect(final.blocks).toBeUndefined();
  });

  it("removes advice and a claim that something was sent, and adds the boundary line once", async () => {
    const { env, account } = await setup();
    const p = scripted([() => say("You should appeal this. I have sent your reply to the office. The letter asks for a passport copy.")]);
    const { final } = await go(deps(env, account, account, { fetch: p.fetch }));
    expect(final.text).toBe("The letter asks for a passport copy.\nI can't tell you what to do, predict what an office will decide, or act as a lawyer or tax adviser.");
  });

  it("answers a tool refusal with a message the model can act on, and never reads another case's item", async () => {
    const { env, account } = await setup();
    const other = `u_turn_other_${++n}`;
    await seedCase(env, other);
    await (await import("@/lib/case/client")).caseClient(other, env).create("deadlines", { id: "ddl_other", title: "Someone else", dueDate: "2027-01-05" });
    const p = scripted([
      () => callTools([["get_case_item", { collection: "deadlines", id: "ddl_other" }], ["get_letter", { document_id: "nope" }], ["get_case_item", { collection: "bogus" }]]),
      () => say("I cannot find that in your case."),
    ]);
    await go(deps(env, account, account, { fetch: p.fetch }));
    const results = JSON.stringify(p.calls[1]!.messages);
    expect(results).toContain("not_in_case");
    expect(results).toContain("example");
    expect(results).not.toContain("Someone else");
    expect(results).not.toContain("2027-01-05");
  });

  it("stops at its caps with a summary built from what it read, and makes at most 6 model calls", async () => {
    const { env, account } = await setup();
    const four = () => callTools(Array.from({ length: 4 }, (): [string, unknown] => ["get_case_item", { collection: "deadlines", id: "ddl_sum" }]));
    const p = scripted([four, four, four, four, four, four, four]);
    const { final } = await go(deps(env, account, account, { fetch: p.fetch }));
    expect(p.calls.length).toBeLessThanOrEqual(TURN.maxRounds);
    expect(p.calls.length).toBe(3);
    expect(final.text.split("\n")[0]).toBe("I had to stop before finishing. Here is what I found so far.");
    expect(final.text).toContain("- Reply to the summons: 14 December 2026");
    expect(final.blocks).toEqual([expect.objectContaining({ type: "countdown", daysLeft: 14 })]);
  });

  it("residence_status gives counts and the stage, with no forecast", async () => {
    const { env, account } = await setup();
    const p = scripted([() => callTools([["residence_status", {}]]), () => say("Your case is at the prepare stage.")]);
    const { final, stages } = await go(deps(env, account, account, { fetch: p.fetch }));
    const result = JSON.stringify(p.calls[1]!.messages);
    expect(result).toContain('\\"stage\\":\\"prepare\\"');
    expect(result).toContain('\\"daysToFile\\":63');
    expect(result).toContain("decisionClock");
    expect(stages.map((s) => s.key)).toContain("stage.reading_case");
    expect(final.suggestions).toEqual([{ key: "assistant.suggest.whats_next" }]);
  });
});

describe("advice questions, allowance, budget and the kill switch", () => {
  it.each(["Should I appeal?", "क्या मुझे अपील करनी चाहिए?", "Чи варто мені подавати апеляцію?", "நான் மேல்முறையீடு செய்ய வேண்டுமா?"])(
    "%s gets the boundary line and the three things Mila can do, with no model call and no allowance spent", async (text) => {
      const { env, account } = await setup();
      const p = scripted([() => say("never reached")]);
      const { final } = await go(deps(env, account, account, { fetch: p.fetch, plan: "free" }), baseInput({ text }));
      expect(p.calls).toHaveLength(0);
      expect(final.text.split("\n")).toHaveLength(4);
      expect(final.text).toContain("I can't tell you what to do");
      expect(final.left_today).toBe(10);
    });

  it("spends one of today's questions per answer, refuses the next at zero with left_today 0, and refunds a failed turn", async () => {
    const { env, account } = await setup();
    const ok = scripted([() => say("The letter asks for a passport copy.")]);
    const d = deps(env, account, account, { fetch: ok.fetch, plan: "free" });
    expect((await go(d)).final.left_today).toBe(9);
    const broken = scripted([() => { throw new Error("provider down"); }]);
    const failed = await failure(go({ ...d, fetch: async () => new Response("no", { status: 500 }) }));
    expect(failed.code).toBe("model_error");
    expect(broken.calls).toHaveLength(0);
    expect(await questionsLeft(env, account, "free")).toBe(9);
    for (let i = 0; i < 9; i++) await go(d);
    const limit = await failure(go(d));
    expect(limit).toMatchObject({ code: "daily_limit", leftToday: 0 });
    expect(ok.calls).toHaveLength(10);
  });

  it("returns over_budget when the day's model cap is reached, and models_disabled with no request at all", async () => {
    const tight = await setup({ MODEL_DAILY_USD_CAP: "0.000001" });
    const p = scripted([() => say("hi")]);
    expect(await failure(go(deps(tight.env, tight.account, tight.account, { fetch: p.fetch })))).toMatchObject({ code: "over_budget" });
    expect(p.calls).toHaveLength(0);
    expect(await questionsLeft(tight.env, tight.account, "one_case")).toBe(60);

    const off = await setup({ MODELS_DISABLED: "1" });
    expect(await failure(go(deps(off.env, off.account, off.account, { fetch: p.fetch })))).toMatchObject({ code: "models_disabled" });
    expect(p.calls).toHaveLength(0);
  });

  it("holds the assistant's own spend cap apart from the global one", async () => {
    const { env, account } = await setup({ ASSISTANT_DAILY_USD_CAP: "0.000001" });
    const p = scripted([() => say("hi")]);
    expect(await failure(go(deps(env, account, account, { fetch: p.fetch })))).toMatchObject({ code: "over_budget" });
    const global = await env.DB.prepare("SELECT spent_micro FROM budgets WHERE kind = 'model_usd' AND scope = 'global'").first<{ spent_micro: number }>();
    expect(global?.spent_micro ?? 0).toBe(0);
  });
});

describe("one chat, one turn at a time", () => {
  it("a second turn that read the same chat version fails and costs the person no question", async () => {
    const { env, account } = await setup();
    const chat = chatClient(account, env);
    const t = await chat.create({ origin: "sheet", originPage: null });
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let arrived = 0;
    const p = scripted([async () => { arrived++; await gate; return say("The letter asks for a passport copy."); }]);
    const d = deps(env, account, account, { fetch: p.fetch });
    const both = Promise.allSettled([go(d, baseInput({ thread_id: t.id })), go(d, baseInput({ thread_id: t.id, text: "And the deadline?" }))]);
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
    expect(await failure(go(deps(env, account, account, { fetch: p.fetch }), baseInput({ thread_id: "th_forged" })))).toMatchObject({ code: "not_in_case", message: "That chat is not in this case." });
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
    const { env, account } = await setup({ MODEL_AGENT_USER_PROVIDER: "meta", MODEL_AGENT_USER_MODEL: "muse-spark-1.3", MODEL_API_KEY: "meta-key" });
    const p = scripted([() => say("hi")]);
    const err = await failure(go(deps(env, account, account, { fetch: p.fetch })));
    expect(err.code).toBe("model_error");
    expect(p.urls).toEqual([]);
    expect(await questionsLeft(env, account, "one_case")).toBe(60);
  });
});
