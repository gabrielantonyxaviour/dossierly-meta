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
import { replyLocale } from "./guards/reply-script";
import { prepareGuide } from "./guide/prepare";
import { isAdviceAsk } from "./guards";
import { modelHistory } from "./history";
import { letterDeadline } from "./letter-deadline";
import { Ledger } from "./ledger";
import { TURN, type AssistantPlan } from "./limits";
import { runLoop } from "./loop";
import { makeMasker } from "./masking";
import { originPageFor, resolvePage } from "./page-context";
import { caseDataMessage, systemRules } from "./prompt";
import type { StageKey } from "./registry/labels";
import type { FinalEvent, StageEvent, TurnErrorCode, TurnInput } from "./schema";
import { turnMeter } from "./spend";
import type { Thread } from "./store";

export class TurnError extends Error {
  constructor(
    message: string,
    readonly code: TurnErrorCode,
    readonly status = 400,
    readonly leftToday?: number,
  ) {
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
  guide: boolean;
  cases?: CaseClient;
  chat?: ChatApi;
  /** The provider seam: tests script the model here. */
  fetch?: FetchLike;
  now?: () => Date;
  signal?: AbortSignal;
}

const CODES: Record<string, [TurnErrorCode, number]> = {
  over_budget: ["over_budget", 429],
  user_cap: ["user_cap", 429],
  models_disabled: ["models_disabled", 503],
  rate_limited: ["rate_limited", 429],
  chat_limit: ["chat_limit", 409],
  invalid: ["invalid", 400],
  not_in_case: ["not_in_case", 404],
  thread_busy: ["thread_busy", 409],
  chat_full: ["chat_full", 409],
  person_removed: ["not_in_case", 404],
};

/** Maps anything thrown in a turn to the `{ error, code }` the caller sends. Never a stack or provider text. */
export function toTurnError(e: unknown): TurnError {
  if (e instanceof TurnError) return e;
  if (e instanceof ModelError || e instanceof ApiError) {
    const hit = e.code ? CODES[e.code] : undefined;
    if (hit) return new TurnError(e.message, hit[0], hit[1]);
    if (e instanceof ModelError)
      return new TurnError("Mila could not answer just now. Try again.", "model_error", 502);
  }
  return new TurnError("Something went wrong on our side", "model_error", 500);
}

async function persist(
  chat: ChatApi,
  thread: Thread | null,
  input: TurnInput,
  reply: Finished,
  page: string | undefined,
  originPage: ReturnType<typeof originPageFor>,
  refused: boolean,
  signal?: AbortSignal,
): Promise<{ threadId: string; messageIds: string[] }> {
  const meta = { ...(page ? { page } : {}), ...(refused ? { refused: true } : {}) };
  const user = { text: input.text, ...meta };
  const assistant = {
    text: reply.text,
    blocks: reply.blocks,
    refs: reply.refs,
    suggestions: reply.suggestions,
    ui_actions: reply.ui_actions,
    ...meta,
  };
  const saved = thread
    ? await chat.appendTurn(thread.id, thread.version, user, assistant, signal)
    : await chat.startTurn(input.origin, originPage, user, assistant, signal);
  return { threadId: saved.thread.id, messageIds: saved.messageIds };
}

export async function runTurn(deps: TurnDeps, request: TurnInput, emit: (e: StageEvent) => void): Promise<FinalEvent> {
  const { env, plan } = deps;
  const input = { ...request, locale: replyLocale(request.text, request.locale) };
  const stage = (key: StageKey) => emit({ key });
  const now = deps.now?.() ?? new Date();
  const cases = deps.cases ?? caseClient(deps.userId, env);
  const chat = deps.sample ? null : (deps.chat ?? chatClient(deps.userId, env));
  const resolve = resolverFor(input.locale);

  deps.signal?.throwIfAborted();
  stage("stage.reading_case");
  const snapshot = await cases.snapshot();
  const thread = chat && input.thread_id ? await chat.get(input.thread_id) : null;
  const page = resolvePage(input.page_context, snapshot);
  const originPage = originPageFor(input.page_context, snapshot);
  const save = (reply: Finished, refused = false) => {
    deps.signal?.throwIfAborted();
    return chat
      ? persist(chat, thread, input, reply, page?.page, originPage, refused, deps.signal)
      : { threadId: "sample", messageIds: [] as string[] };
  };

  if (isAdviceAsk(input.text)) {
    // A question that asks for advice or a prediction is never sent to the model, and costs no allowance.
    const reply: Finished = { text: boundaryReply(resolve), blocks: [], refs: [], suggestions: [], trims: [] };
    const saved = await save(reply, true);
    return {
      text: reply.text,
      thread_id: saved.threadId,
      message_ids: saved.messageIds,
      left_today: await questionsLeft(env, deps.accountId, plan),
    };
  }

  const guide = deps.guide ? await prepareGuide(deps, input, page, snapshot) : undefined;
  if (guide?.early) {
    const reply = guide.early;
    const saved = await save(reply);
    return { text: reply.text, suggestions: reply.suggestions, ui_actions: reply.ui_actions,
      thread_id: saved.threadId, message_ids: saved.messageIds,
      left_today: await questionsLeft(env, deps.accountId, plan) };
  }

  const reserved = await reserveQuestion(env, deps.accountId, plan);
  if (!reserved) throw new TurnError("Today's questions are used. They come back tomorrow.", "daily_limit", 429, 0);
  let meter: ReturnType<typeof turnMeter> | undefined;
  let committed = false;
  try {
    meter = turnMeter(env, deps.userId, deps.signal, deps.fetch, { accountId: deps.accountId, plan });
    const ledger = new Ledger(warsawToday(now));
    ledger.seedCaseDates(snapshot);
    const masker = makeMasker(snapshot);
    const history = chat && thread ? await chat.history(thread.id, TURN.historyMessages) : [];
    const maskedQuestion = masker.mask(input.text);
    ledger.addUserText(maskedQuestion);
    const readTools = { snapshot, masker, ledger, now };
    const rules = systemRules(input.locale, deps.guide);
    const messages: ToolMessage[] = [
      { role: "system", content: [rules, guide?.context].filter(Boolean).join("\n") },
      ...modelHistory(history, readTools),
      { role: "user", content: caseDataMessage(snapshot, ledger, now, page, masker, deps.guide) },
      { role: "user", content: maskedQuestion },
    ];
    const result = await runLoop({
      call: meter.call,
      signal: deps.signal,
      messages,
      env,
      tools: guide ? { ...readTools, locale: input.locale, scope: guide.scope, guide: guide.state } : readTools,
      stage,
    });
    deps.signal?.throwIfAborted();
    stage("stage.checking");
    const plain = !guide || (guide.state.intent.kind === "plain" && !guide.state.menu && !ledger.previews.length);
    const deadline = plain ? letterDeadline(input, page, snapshot, ledger, history.at(-1)?.letterId) : null;
    const raw = deadline?.text ?? result.text ?? capSummary(ledger, input.locale);
    const reply = finishReply({
      raw,
      masker,
      ledger,
      snapshot,
      locale: input.locale,
      guide: guide?.state,
      toolsUsed: result.toolsUsed,
      deadlineId: deadline?.deadlineId,
    });
    const saved = await save(reply);
    committed = true;
    return {
      text: reply.text,
      ...(reply.ui_actions?.length ? { ui_actions: reply.ui_actions } : {}),
      ...(reply.blocks.length ? { blocks: reply.blocks } : {}),
      ...(reply.refs.length ? { refs: reply.refs } : {}),
      ...(reply.suggestions.length ? { suggestions: reply.suggestions } : {}),
      thread_id: saved.threadId,
      message_ids: saved.messageIds,
      left_today: reserved.left,
    };
  } catch (e) {
    await refundQuestion(env, deps.accountId, reserved.day);
    throw toTurnError(e);
  } finally {
    await meter?.close(!committed && deps.signal?.aborted === true);
  }
}
