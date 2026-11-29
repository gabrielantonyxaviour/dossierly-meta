/*
 * One turn (docs/agent-design.md 4.1): the snapshot of THIS person's case is the only case it can read. The
 * question is masked, history comes from the person's own saved chat (never from the browser), the model and
 * tools run under caps, and the reply is restored, rendered and guarded before one DO transaction saves both
 * messages under the chat's version. The reply arrives whole; only the stage lines stream.
 */
import { caseClient, type CaseClient } from "../case/client";
import { warsawToday } from "../case/warsaw";
import type { ToolMessage } from "../model/anthropic-tools";
import type { FetchLike } from "../model/net";
import { ModelError } from "../model/types";
import type { Env } from "../server/env";
import { ApiError } from "../server/http";
import { reserveQuestion, refundQuestion, questionsLeft } from "./allowance";
import { chatClient, type ChatApi } from "./chat-client";
import { capSummary, finishReply, type Finished } from "./finish";
import { boundaryReply, resolverFor } from "./fixed-lines";
import { isAdviceAsk } from "./guards";
import { Ledger } from "./ledger";
import { TURN, type AssistantPlan } from "./limits";
import { runLoop } from "./loop";
import { makeMasker } from "./masking";
import { originPageFor, resolvePage } from "./page-context";
import { caseSummary, pageLines, systemRules } from "./prompt";
import type { StageKey } from "./registry/labels";
import type { FinalEvent, StageEvent, TurnErrorCode, TurnInput } from "./schema";
import { assistantRole, meteredToolChat } from "./spend";
import type { Thread } from "./store";

export class TurnError extends Error {
  constructor(message: string, readonly code: TurnErrorCode, readonly status = 400, readonly leftToday?: number) {
    super(message);
  }
}

export interface TurnDeps {
  env: Env;
  /** The case key (or the shared sample id) this turn reads. */
  userId: string;
  accountId: string;
  plan: AssistantPlan;
  /** The shared sample case: its Durable Object is shared by every visitor, so nothing is saved there. */
  sample: boolean;
  cases?: CaseClient;
  chat?: ChatApi;
  /** The provider seam: tests script the model here. */
  fetch?: FetchLike;
  now?: () => Date;
}

const CODES: Record<string, [TurnErrorCode, number]> = {
  over_budget: ["over_budget", 429], models_disabled: ["models_disabled", 503], rate_limited: ["rate_limited", 429],
  not_in_case: ["not_in_case", 404], thread_busy: ["thread_busy", 409], chat_full: ["chat_full", 409], person_removed: ["not_in_case", 404],
};

/** Maps anything thrown in a turn to the `{ error, code }` the caller sends. Never a stack or provider text. */
export function toTurnError(e: unknown): TurnError {
  if (e instanceof TurnError) return e;
  if (e instanceof ModelError || e instanceof ApiError) {
    const hit = e.code ? CODES[e.code] : undefined;
    if (hit) return new TurnError(e.message, hit[0], hit[1]);
    if (e instanceof ModelError) return new TurnError("Mila could not answer just now. Try again.", "model_error", 502);
  }
  return new TurnError("Something went wrong on our side", "model_error", 500);
}

const toMessages = (history: Array<{ role: "user" | "assistant"; text: string }>, mask: (s: string) => string): ToolMessage[] => {
  const lead = history.findIndex((m) => m.role === "user");
  return (lead < 0 ? [] : history.slice(lead)).map((m) => ({ role: m.role, content: mask(m.text) }) as ToolMessage);
};

async function persist(
  chat: ChatApi, thread: Thread | null, input: TurnInput, reply: Finished, page: string | undefined,
  originPage: ReturnType<typeof originPageFor>,
): Promise<{ threadId: string; messageIds: string[] }> {
  const t = thread ?? await chat.create({ origin: input.origin, originPage });
  const { messageIds } = await chat.appendTurn(t.id, t.version,
    { text: input.text, ...(page ? { page } : {}) },
    { text: reply.text, blocks: reply.blocks, refs: reply.refs, suggestions: reply.suggestions, ...(page ? { page } : {}) });
  return { threadId: t.id, messageIds };
}

export async function runTurn(deps: TurnDeps, input: TurnInput, emit: (e: StageEvent) => void): Promise<FinalEvent> {
  const { env, plan } = deps;
  const stage = (key: StageKey) => emit({ key });
  const now = deps.now?.() ?? new Date();
  const cases = deps.cases ?? caseClient(deps.userId, env);
  const chat = deps.sample ? null : deps.chat ?? chatClient(deps.userId, env);
  const resolve = resolverFor(input.locale);

  stage("stage.reading_case");
  const snapshot = await cases.snapshot();
  const thread = chat && input.thread_id ? await chat.get(input.thread_id) : null;
  const page = resolvePage(input.page_context, snapshot);
  const originPage = originPageFor(input.page_context, snapshot);
  const save = async (reply: Finished) => (chat
    ? persist(chat, thread, input, reply, page?.page, originPage)
    : { threadId: "sample", messageIds: [] as string[] });

  if (isAdviceAsk(input.text)) {
    // A question that asks for advice or a prediction is never sent to the model, and costs no allowance.
    const reply: Finished = { text: boundaryReply(resolve), blocks: [], refs: [], suggestions: [], trims: [] };
    const saved = await save(reply);
    return { text: reply.text, thread_id: saved.threadId, message_ids: saved.messageIds, left_today: await questionsLeft(env, deps.accountId, plan) };
  }

  const reserved = await reserveQuestion(env, deps.accountId, plan);
  if (!reserved) throw new TurnError("Today's questions are used. They come back tomorrow.", "daily_limit", 429, 0);
  try {
    const cfg = assistantRole(env);
    const ledger = new Ledger(warsawToday(now));
    ledger.addUserText(input.text);
    const masker = makeMasker(snapshot);
    const system = [systemRules(input.locale), masker.mask(caseSummary(snapshot, ledger, now)), masker.mask(pageLines(page))]
      .filter(Boolean).join("\n\n");
    const history = chat && thread ? await chat.history(thread.id, TURN.historyMessages) : [];
    const messages: ToolMessage[] = [
      { role: "system", content: system }, ...toMessages(history, (s) => masker.mask(s)),
      { role: "user", content: masker.mask(input.text) },
    ];
    const result = await runLoop({
      call: (m, tools) => meteredToolChat({ env, cfg, userId: deps.userId, fetch: deps.fetch }, { messages: m, tools }),
      messages, tools: { snapshot, masker, ledger, now }, stage,
    });
    stage("stage.checking");
    const raw = result.text ?? capSummary(ledger, input.locale);
    const reply = finishReply({ raw, masker, ledger, snapshot, locale: input.locale, toolsUsed: result.toolsUsed });
    const saved = await save(reply);
    return {
      text: reply.text, ...(reply.blocks.length ? { blocks: reply.blocks } : {}), ...(reply.refs.length ? { refs: reply.refs } : {}),
      ...(reply.suggestions.length ? { suggestions: reply.suggestions } : {}),
      thread_id: saved.threadId, message_ids: saved.messageIds, left_today: reserved.left,
    };
  } catch (e) {
    await refundQuestion(env, deps.accountId);
    throw toTurnError(e);
  }
}
