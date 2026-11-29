import { assistantError, assistantGate, withinBurst, type AssistantCtx } from "@/lib/assistant/route";
import { TURN } from "@/lib/assistant/limits";
import { turnInputSchema, type TurnInput } from "@/lib/assistant/schema";
import { runTurn, toTurnError, TurnError } from "@/lib/assistant/turn";
import { boundedJson } from "@/lib/server/request";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const enc = new TextEncoder();

/** Reads and validates the body before the stream opens; a failure becomes the stream's one `error` event. */
async function prepare(req: Request, ctx: AssistantCtx): Promise<{ input: TurnInput } | { early: TurnError }> {
  try {
    if (!(await withinBurst(ctx, "turn")))
      return { early: new TurnError("Too many questions at once. Try again in a moment.", "rate_limited", 429) };
    return { input: await boundedJson(req, turnInputSchema, TURN.maxBodyBytes) };
  } catch {
    // Too large, not JSON, or not the shape of a turn: one plain code for all of them.
    return { early: new TurnError("Invalid request", "invalid", 400) };
  }
}

/**
 * One turn as server-sent events: `stage` lines while Mila works, then exactly one `final` (the whole reply) or one
 * `error`. A request refused before the stream (flag off, no session, wrong origin) is a plain JSON error.
 */
export async function POST(req: Request) {
  let ctx: AssistantCtx;
  try {
    ctx = await assistantGate(req, { write: true });
  } catch (e) {
    return assistantError(e);
  }
  const prepared = await prepare(req, ctx);
  const stopped = new AbortController();
  const signal = AbortSignal.any([req.signal, stopped.signal]);
  let running: Promise<void>;
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      stopped.abort();
      return running;
    },
    start(controller) {
      running = serve(controller);
    },
  });
  async function serve(controller: ReadableStreamDefaultController<Uint8Array>) {
    const send = (event: string, data: unknown) => {
      if (!signal.aborted) {
        controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      }
    };
    try {
      if ("early" in prepared) throw prepared.early;
      const final = await runTurn(
        { env: ctx.env, userId: ctx.userId, accountId: ctx.accountId, plan: ctx.plan, sample: ctx.sample, signal },
        prepared.input,
        (stage) => send("stage", stage),
      );
      send("final", final);
    } catch (e) {
      const err = toTurnError(e);
      send("error", {
        error: err.message,
        code: err.code,
        ...(err.leftToday === undefined ? {} : { left_today: err.leftToday }),
      });
    } finally {
      try {
        controller.close();
      } catch {
        /* already closed */
      }
    }
  }
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
