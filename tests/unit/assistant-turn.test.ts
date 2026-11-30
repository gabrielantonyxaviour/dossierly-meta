import "./assistant-nolive";
import { describe, expect, it } from "vitest";
import { chatClient } from "@/lib/assistant/chat-client";
import { fixedLine, LINE_KEYS } from "@/lib/assistant/fixed-lines";
import { caseClient } from "@/lib/case/client";
import { TURN } from "@/lib/assistant/limits";
import { finalEventSchema } from "@/lib/assistant/schema";
import { go, setup } from "./assistant-turn-helpers";
import {
  ADDRESS,
  baseInput,
  CASE_NO,
  deps,
  NAME,
  PESEL,
  say,
  scripted,
  seedCase,
  tagOf,
  callTools,
} from "./assistant-fixtures";

describe("what Claude receives", () => {
  it("is placeholders, never the name, PESEL, address or case number, and the reply restores them", async () => {
    const { env, account } = await setup();
    const p = scripted([
      (body) =>
        say(
          `Hello [NAME_1]. The letter's reference is [CASE_1] and it is due {{date:${tagOf(body, "2026-12-14")}}}.`,
        ),
    ]);
    const { final } = await go(
      deps(env, account, account, { fetch: p.fetch }),
      baseInput({
        text: `I am ${NAME}, PESEL ${PESEL}, living at ${ADDRESS}. What does the letter ${CASE_NO} want?`,
      }),
    );
    const sent = JSON.stringify(p.calls);
    for (const secret of [NAME, "Arjun", "Raman", PESEL, CASE_NO, "Marszałkowska 10/12"])
      expect(sent, secret).not.toContain(secret);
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
    expect(run.results).toEqual([
      expect.objectContaining({ feature: "assistant", model: "claude-haiku-5-5", tokens_in: 1200 }),
    ]);
    const row = run.results[0] as { cost_micro: number };
    expect(row.cost_micro).toBeGreaterThan(0);
    expect(row.cost_micro).toBeLessThan(4000);
  });

  it("history comes from the saved chat, never from the request", async () => {
    const { env, account } = await setup();
    const chat = chatClient(account, env);
    const t = await chat.create({ origin: "sheet", originPage: null });
    await chat.appendTurn(
      t.id,
      t.version,
      { text: "Earlier I asked about the zebra clause" },
      { text: "The zebra clause is not in your case." },
    );
    const p = scripted([() => say("Noted.")]);
    const { final } = await go(
      deps(env, account, account, { fetch: p.fetch }),
      baseInput({ thread_id: t.id, text: "And now?" }),
    );
    const body = JSON.stringify(p.calls[0]!.messages);
    expect(body).toContain("zebra clause");
    expect(p.calls[0]!.messages.at(-1)).toMatchObject({ role: "user" });
    const saved = await chat.messages(t.id);
    expect(saved.messages.map((m) => m.text)).toEqual([
      "Earlier I asked about the zebra clause",
      "The zebra clause is not in your case.",
      "And now?",
      "Noted.",
    ]);
    expect(final.thread_id).toBe(t.id);
    expect(final.message_ids).toHaveLength(2);
  });
});

describe("tools, blocks and the ledger", () => {
  it("builds a countdown, law quote and letter card from the ledger", async () => {
    const { env, account } = await setup();
    const p = scripted([
      () =>
        callTools([
          ["get_letter", { document_id: "doc_sum" }],
          ["quote_article", { act: "KPA", article: "57", paragraph: "1" }],
        ]),
      (body) => {
        const id = tagOf(body, "2026-12-14");
        return say("The office wants a passport copy. " +
          `Reply by {{date:${id}}}, {{days:${id}}}, as {{law:kpa57.1}} counts days.`);
      },
    ]);
    const { final, stages } = await go(deps(env, account, account, { fetch: p.fetch }));
    expect(final.text).toBe(
      "The office wants a passport copy. Reply by 14 December 2026, in 14 days, as KPA art. 57 §1 counts days.",
    );
    expect(final.blocks).toEqual([
      {
        type: "countdown",
        deadlineId: "ddl_sum",
        title: "Reply to the summons",
        dueDate: "2026-12-14",
        daysLeft: 14,
        article: {
          label: "KPA art. 57 §1, art. 64 §2",
          url: "https://api.sejm.gov.pl/eli/acts/DU/2025/1691/text.pdf",
        },
      },
      expect.objectContaining({
        type: "law_quote",
        act: "KPA",
        article: "57",
        paragraph: "1",
        text: expect.stringContaining("Jeżeli początkiem terminu"),
      }),
      {
        type: "letter",
        documentId: "doc_sum",
        from: "Mazowiecki Urząd Wojewódzki",
        dated: "2026-11-10",
        reference: CASE_NO,
      },
    ]);
    expect(finalEventSchema.safeParse(final).success).toBe(true);
    expect(stages.map((s) => s.key)).toEqual([
      "stage.reading_case",
      "stage.reading_letter",
      "stage.quoting",
      "stage.checking",
    ]);
    expect(final.suggestions).toBeUndefined();
    expect(JSON.stringify(p.calls[1]!.messages)).not.toContain(CASE_NO);
  });

  it("removes an invented date and explains the cut", async () => {
    const { env, account } = await setup();
    const p = scripted([() => say("Your deadline is 3 January 2027. The letter asks for your passport copy.")]);
    const { final } = await go(deps(env, account, account, { fetch: p.fetch }));
    expect(final.text).toBe(
      ["The letter asks for your passport copy.", fixedLine(LINE_KEYS.dateOnly, "en")].join("\n"),
    );
    expect(final.blocks).toBeUndefined();
  });

  it("removes advice and a claim that something was sent, and adds the boundary line once", async () => {
    const { env, account } = await setup();
    const p = scripted([
      () => say("You should appeal this. I have sent your reply to the office. The letter asks for a passport copy."),
    ]);
    const { final } = await go(deps(env, account, account, { fetch: p.fetch }));
    expect(final.text).toBe(
      [
        "The letter asks for a passport copy.",
        fixedLine(LINE_KEYS.removedAdvice, "en"),
        fixedLine(LINE_KEYS.cannotAct, "en"),
      ].join("\n"),
    );
  });

  it("answers a tool refusal with a message the model can act on, and never reads another case's item", async () => {
    const { env, account } = await setup();
    const other = `u_turn_other_${crypto.randomUUID()}`;
    await seedCase(env, other);
    await (await import("@/lib/case/client"))
      .caseClient(other, env)
      .create("deadlines", { id: "ddl_other", title: "Someone else", dueDate: "2027-01-05" });
    const p = scripted([
      () =>
        callTools([
          ["get_case_item", { collection: "deadlines", id: "ddl_other" }],
          ["get_letter", { document_id: "nope" }],
          ["get_case_item", { collection: "bogus" }],
        ]),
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
    const four = () =>
      callTools(
        Array.from({ length: 4 }, (): [string, unknown] => [
          "get_case_item",
          { collection: "deadlines", id: "ddl_sum" },
        ]),
      );
    const p = scripted([four, four, four, four, four, four, four]);
    const { final } = await go(deps(env, account, account, { fetch: p.fetch }));
    expect(p.calls.length).toBeLessThanOrEqual(TURN.maxRounds);
    expect(p.calls.length).toBe(3);
    expect(final.text.split("\n")[0]).toBe(fixedLine(LINE_KEYS.capReached, "en"));
    expect(final.text).toContain("- Reply to the summons: 14 December 2026");
    expect(final.blocks).toEqual([expect.objectContaining({ type: "countdown", daysLeft: 14 })]);
  });

  it("gives Mila the business checklist and sources Article 142 for this case", async () => {
    const { env, account } = await setup();
    await caseClient(account, env).patchProfile({ permitType: "temporary_residence_business" });
    const p = scripted([
      () => callTools([["residence_status", {}], ["quote_article", { act: "UoC", article: "142", paragraph: "1" }]]),
      () => say("The checklist includes your business registration."),
    ]);
    await go(deps(env, account, account, { fetch: p.fetch }));
    const sent = JSON.stringify(p.calls[1]!.messages);
    expect(sent).toContain("temporary_residence_business");
    expect(sent).toContain("business_registration");
    expect(sent).toContain("12-krotność");
  });

  it("residence_status gives counts and the stage, with no forecast", async () => {
    const { env, account } = await setup();
    const p = scripted([
      () => callTools([["residence_status", {}]]),
      () => say("Your case is at the prepare stage."),
    ]);
    const { final, stages } = await go(deps(env, account, account, { fetch: p.fetch }));
    const result = JSON.stringify(p.calls[1]!.messages);
    expect(result).toContain('\\"stage\\":\\"prepare\\"');
    expect(result).toContain('\\"daysToFile\\":63');
    expect(result).toContain("decisionClock");
    expect(stages.map((s) => s.key)).toContain("stage.reading_case");
    expect(final.suggestions).toEqual([{ key: "assistant.suggest.whats_next" }]);
  });
});
