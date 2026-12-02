"use client";
import type { PageContext } from "./store";

/* The client half of /api/assistant/*. Every call carries the active person through the shell's fetch wrapper. */
import { finalEventSchema, type Block, type FinalEvent, type MessageDto, type OriginPage, type Ref, type Suggestion, type ThreadDto } from "@/lib/assistant/schema";
import { track } from "@/lib/client/analytics";

export type { Block, OriginPage, Ref, Suggestion };
export type Message = MessageDto;
export type Thread = ThreadDto;
export type Final = FinalEvent;
export type TurnError = { error: string; code?: string };

async function json<T>(res: Response | null): Promise<T> {
  const body = (await res?.json().catch(() => null)) as T | TurnError | null;
  if (!res?.ok) throw Object.assign(new Error((body as TurnError | null)?.error ?? "failed"), {
    code: (body as TurnError | null)?.code ?? (res ? String(res.status) : "offline"), status: res?.status ?? 0,
  });
  return body as T;
}

const send = (url: string, method: string, body?: unknown) => fetch(url, {
  method, headers: body ? { "content-type": "application/json" } : undefined,
  body: body ? JSON.stringify(body) : undefined, cache: "no-store",
}).catch(() => null);

export const assistantApi = {
  status: () => send("/api/assistant/status", "GET")
    .then((r) => json<{ enabled: boolean; guide: boolean; leftToday: number | null; sample: boolean }>(r)),
  threads: (q?: { page?: string; q?: string }) => {
    const p = new URLSearchParams();
    if (q?.page) p.set("page", q.page);
    if (q?.q) p.set("q", q.q);
    return send(`/api/assistant/threads${p.size ? `?${p}` : ""}`, "GET").then((r) => json<{ threads: Thread[] }>(r));
  },
  thread: (id: string, cursor?: string) =>
    send(`/api/assistant/threads/${encodeURIComponent(id)}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, "GET")
      .then((r) => json<{ thread: Thread; messages: Message[]; nextCursor: string | null }>(r)),
  patch: (id: string, patch: { title?: string; pinned?: boolean; archived?: boolean }) =>
    send(`/api/assistant/threads/${encodeURIComponent(id)}`, "PATCH", patch).then((r) => json<{ thread: Thread }>(r)),
  remove: (id: string) => send(`/api/assistant/threads/${encodeURIComponent(id)}`, "DELETE").then((r) => json<unknown>(r)),
};

export type TurnInput = {
  thread_id?: string; text: string; page_context?: PageContext & { targets?: string[]; rows?: string[] };
  origin: "page" | "sheet"; mode: "chat"; locale: string;
  route_choice?: { walkthrough: string; route: "tell" | "fill" | "show" };
  walkthrough?: { id: string; step: string };
};

/** One turn over SSE: stage keys while Mila works, then exactly one final or one error. */
export async function runTurn(input: TurnInput, on: { stage: (key: string, params?: Record<string, string>) => void },
  signal: AbortSignal): Promise<Final> {
  const res = await fetch("/api/assistant/turn", {
    method: "POST", headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify({ ...input, page_context: input.page_context && pageBody(input.page_context) }), signal,
  });
  if (!res.ok || !res.body) await json<never>(res);
  track("assistant_message");
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let cut: number;
    while ((cut = buf.indexOf("\n\n")) >= 0) {
      const frame = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      const event = /^event: (.+)$/m.exec(frame)?.[1]?.trim();
      const data = frame.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
      if (!event || !data) continue;
      const parsed = JSON.parse(data) as Record<string, unknown>;
      if (event === "stage") on.stage(String(parsed.key), parsed.params as Record<string, string> | undefined);
      if (event === "final") {
        const ok = finalEventSchema.safeParse(parsed);
        if (!ok.success) throw Object.assign(new Error("bad reply"), { code: "failed", status: 200 });
        return ok.data;
      }
      if (event === "error") {
        throw Object.assign(new Error(String(parsed.error)), { code: parsed.code, leftToday: parsed.left_today, status: 200 });
      }
    }
  }
  throw Object.assign(new Error("closed"), { code: "closed", status: 0 });
}

/** Ids and targets only: never page text, never chat history (the server re-reads both). */
function pageBody(p: PageContext & { targets?: string[]; rows?: string[] }) {
  return { page: p.page, ...(p.entity ? { entity: p.entity } : {}), ...(p.targets?.length ? { targets: p.targets } : {}),
    ...(p.rows?.length ? { rows: p.rows } : {}) };
}
