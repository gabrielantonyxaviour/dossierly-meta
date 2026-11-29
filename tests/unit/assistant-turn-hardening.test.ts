import "./assistant-nolive";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/assistant/turn/route";
import { chatClient } from "@/lib/assistant/chat-client";
import { questionsLeft } from "@/lib/assistant/allowance";
import { fixedLine } from "@/lib/assistant/fixed-lines";
import { formatDay } from "@/lib/assistant/guards/g1-dates";
import { originPageSchema, TURN_ERROR_CODES } from "@/lib/assistant/schema";
import { runTurn, toTurnError } from "@/lib/assistant/turn";
import { caseClient } from "@/lib/case/client";
import { LOCALES } from "@/lib/i18n/locales";
import { ApiError } from "@/lib/server/http";
import { baseInput, callTools, CASE_NO, deps, say, scripted } from "./assistant-fixtures";
import { req, world } from "./assistant-routes";

afterEach(() => vi.restoreAllMocks());

describe("stopping an SSE turn", () => {
  it("preserves a previous saved turn when Stop arrives after the last model round", async () => {
    const { env, a } = await world();
    const p = scripted([() => say("The office wants a copy.")]);
    const d = deps(env, a, a, { fetch: p.fetch });
    const previous = await runTurn(d, baseInput(), () => {});
    const chat = chatClient(a, env);
    const before = await chat.messages(previous.thread_id);
    const budget = () => env.DB.prepare("SELECT * FROM budgets ORDER BY scope, kind").all();
    const beforeBudget = await budget();
    const stop = new AbortController();
    const result = runTurn({ ...d, signal: stop.signal }, baseInput({ thread_id: previous.thread_id }), (e) => {
      if (e.key === "stage.checking") stop.abort();
    });
    await expect(result).rejects.toThrow();
    expect(await chat.messages(previous.thread_id)).toEqual(before);
    expect(await budget()).toEqual(beforeBudget);
    expect(await questionsLeft(env, a, d.plan)).toBe(previous.left_today);
  });

  it.each(["reader", "request"])("refunds the active and earlier rounds when the %s cancels", async (method) => {
    const w = await world();
    const chat = chatClient(w.a, w.env);
    let started!: () => void;
    const inSecondRound = new Promise<void>((resolve) => {
      started = resolve;
    });
    let stopped = false;
    let calls = 0;
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      if (++calls === 1) return Response.json(callTools([["get_letter", { document_id: "doc_sum" }]]));
      started();
      await new Promise<void>((_resolve, reject) =>
        init.signal!.addEventListener(
          "abort",
          () => {
            stopped = true;
            reject(new Error("aborted"));
          },
          { once: true },
        ),
      );
      throw new Error("provider should have stopped");
    });
    const client = new AbortController();
    const r = new Request(req("/api/assistant/turn", w.cookieA, "POST", baseInput()), { signal: client.signal });
    const response = await POST(r);
    await inSecondRound;
    if (method === "reader") await response.body!.cancel();
    else {
      client.abort();
      await response.text();
    }
    expect(stopped).toBe(true);
    expect(calls).toBe(2);
    expect(await chat.list()).toEqual([]);
    const budget = await w.env.DB.prepare(
      "SELECT kind, spent_micro FROM budgets WHERE kind IN ('model_usd', 'assistant_usd', 'assistant_turns')",
    ).all();
    expect(budget.results).toHaveLength(3);
    expect(budget.results.every((row) => row.spent_micro === 0)).toBe(true);
    expect(await w.env.DB.prepare("SELECT COUNT(*) AS n FROM runs").first()).toEqual({ n: 0 });
  });
});

describe("answers from the stored letter", () => {
  it.each(LOCALES)("answers a deadline chip in %s even when the model cannot confirm it", async (locale) => {
    const { env, a } = await world();
    const p = scripted([() => say("I can't confirm a deadline for this letter.")]);
    const result = await runTurn(
      deps(env, a, a, { fetch: p.fetch }),
      baseInput({
        locale,
        text: fixedLine("assistant.prompt.letter.2", locale),
        page_context: { page: "letter", entity: { kind: "document", id: "doc_sum" } },
      }),
      () => {},
    );
    const date = formatDay("2026-12-14", locale);
    expect(result.text).toBe(`${fixedLine("assistant.page.deadline", locale)}: ${date}.`);
    expect(result.blocks?.[0]).toMatchObject({ type: "countdown", deadlineId: "ddl_sum", daysLeft: 14 });
  });

  it("resolves a follow-up to the previous letter when two letters have the same deadline date", async () => {
    const { env, a } = await world();
    const cases = caseClient(a, env);
    await cases.create("documents", { id: "doc_other", kind: "letter", title: "Request for translations" });
    await cases.create("deadlines", {
      id: "ddl_other", title: "Supply translations", dueDate: "2026-12-14", triggeredBy: "doc_other",
    });
    const p = scripted([
      () => callTools([["get_letter", { document_id: "doc_other" }]]),
      () => say("The office requests translations."),
      () => say("I cannot confirm a deadline."),
    ]);
    const d = deps(env, a, a, { fetch: p.fetch });
    const first = await runTurn(d, baseInput(), () => {});
    const second = await runTurn(d, baseInput({
      thread_id: first.thread_id, text: "When is my reply due?",
    }), () => {});
    expect(second.text).toContain("14 December 2026");
    expect(second.blocks?.filter((block) => block.type === "countdown").map((block) => block.deadlineId))
      .toEqual(["ddl_other"]);
  });

  it("lists the asks and returns the sender, printed date and masked reference from get_letter", async () => {
    const { env, a } = await world();
    await caseClient(a, env).patch("documents", "doc_sum", {
      extractedFields: {
        sender: "Residence Office",
        caseNumber: CASE_NO,
        dateOnLetter: "2026-11-10",
        asks: "Copy of passport; proof of insurance",
      },
    });
    const p = scripted([
      () => callTools([["get_letter", { document_id: "doc_sum" }]]),
      (body) => {
        const blocks = body.messages.at(-1)?.content as Array<{ type: string; content: string }>;
        const tool = JSON.parse(blocks.find((block) => block.type === "tool_result")!.content);
        expect(tool).toMatchObject({
          asks: ["Copy of passport", "proof of insurance"],
          from: expect.any(String),
          dated: expect.stringMatching(/^2026-11-10 \[d\d+\]$/),
          reference: expect.stringMatching(/^\[CASE_\d+\]$/),
        });
        return say(`The letter from ${tool.from} asks for ${tool.asks.join(" and ")}.`);
      },
    ]);
    const answer = await runTurn(deps(env, a, a, { fetch: p.fetch }), baseInput(), () => {});
    expect(answer.text).toBe("The letter from Residence Office asks for Copy of passport and proof of insurance.");
    expect(answer.blocks).toContainEqual(expect.objectContaining({ type: "letter", reference: CASE_NO }));
  });

  it("keeps the date the person typed qualified and shows the real open deadline", async () => {
    const { env, a } = await world();
    const p = scripted([() => say("You mentioned 31 December 2026.")]);
    const result = await runTurn(
      deps(env, a, a, { fetch: p.fetch }),
      baseInput({
        text: "Can you repeat the date I typed, 31 December 2026?",
      }),
      () => {},
    );
    expect(result.text).toContain(fixedLine("assistant.line.typed_date", "en"));
    expect(result.blocks?.[0]).toMatchObject({ type: "countdown", deadlineId: "ddl_sum" });
  });
});

describe("stored chat context", () => {
  it("keeps the refusal visible in chat and omits both halves from later model requests", async () => {
    const { env, a } = await world();
    const p = scripted([() => say("You have one letter.")]);
    const d = deps(env, a, a, { fetch: p.fetch });
    const refused = await runTurn(d, baseInput({ text: "Should I appeal?" }), () => {});
    await runTurn(d, baseInput({ thread_id: refused.thread_id, text: "What letters are here?" }), () => {});
    const rows = await chatClient(a, env).messages(refused.thread_id);
    expect(rows.messages).toHaveLength(4);
    const sent = JSON.stringify(p.calls[0]?.messages);
    expect(sent).not.toContain("Should I appeal?");
    expect(sent).not.toContain(fixedLine("assistant.line.boundary", "en"));
    expect(p.calls).toHaveLength(1);
  });

  it("omits old English and stage labels on read and keeps a document's own title", () => {
    expect(originPageSchema.parse({ page: "plan", label: "Plan" })).toEqual({ page: "plan" });
    const stage = { page: "residence", entity: { kind: "stage", id: "waiting" } };
    expect(originPageSchema.parse({ ...stage, label: "waiting" })).toEqual(stage);
    const letter = { page: "letter", entity: { kind: "document", id: "doc_sum" }, label: "Summons" };
    expect(originPageSchema.parse(letter)).toEqual(letter);
  });

  it.each(["invalid", "thread_busy", "chat_full", "chat_limit", "model_error"])("preserves the %s code", (code) => {
    expect(TURN_ERROR_CODES).toContain(code);
    expect(toTurnError(new ApiError(409, "Test failure", code)).code).toBe(code);
  });
});
