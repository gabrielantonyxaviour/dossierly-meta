import { WebSocket as NodeSocket } from "undici";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import type { OpenReaderSocket } from "../../src/lib/voice/providers/reader-socket";
import type { FetchLike, SttProvider } from "../../src/lib/voice/providers/types";

export const openSocket = async (
  url: string, headers: Record<string, string>, signal: AbortSignal, report?: (code: string) => void,
): ReturnType<OpenReaderSocket> => {
  signal.throwIfAborted();
  const auth = new Headers(headers);
  auth.delete("upgrade");
  const ws = new NodeSocket(url.replace(/^https:/, "wss:"), { headers: Object.fromEntries(auth) });
  await new Promise<void>((resolve, reject) => {
    const stop = () => { ws.close(); reject(new Error("Socket connection failed")); };
    ws.addEventListener("error", stop, { once: true });
    ws.addEventListener("open", () => {
      signal.removeEventListener("abort", stop);
      ws.removeEventListener("error", stop);
      resolve();
    }, { once: true });
    signal.addEventListener("abort", stop, { once: true });
  });
  ws.addEventListener("message", e => {
    if (typeof e.data !== "string") return;
    try {
      const result = z.object({ type: z.literal("error"), error: z.object({ code: z.string() }) })
        .safeParse(JSON.parse(e.data));
      if (result.success && /^(insufficient_quota|credit_balance_exhausted|invalid_api_key)$/.test(
        result.data.error.code,
      )) report?.(result.data.error.code);
    } catch { /* The adapter validates packets itself. */ }
  });
  return ws as unknown as WebSocket;
};

export function nodeFetch(f: FetchLike, report: (code: string) => void): FetchLike {
  return async (url, init) => {
    const headers = new Headers(init?.headers);
    if (headers.get("Upgrade")?.toLowerCase() === "websocket") {
      const ws = await openSocket(url, Object.fromEntries(headers), init?.signal ?? AbortSignal.timeout(8000), report);
      return Object.assign(new Response(null), { webSocket: Object.assign(ws, { accept() {} }) });
    }
    const res = await f(url, init);
    if (!res.ok) report("http_" + res.status);
    return res;
  };
}

export async function liveTranscript(stt: SttProvider, pcm: Buffer, lang: string) {
  const signal = AbortSignal.timeout(15_000);
  const result: string[] = [];
  let ends = 0;
  let failed = false;
  const client = stt.live({ languageBias: [lang], keywords: [] }, {
    onSpeechStart() {}, onSpeechEnd() { ends++; }, onPartial() {},
    onFinal(text) { result.push(text); }, onError() { failed = true; }, onClose() { failed = true; },
  });
  const waitFor = async (check: () => boolean) => {
    while (!check()) {
      if (failed) throw new Error("Live speech interrupted");
      await delay(20, undefined, { signal });
    }
  };
  try {
    await Promise.race([client.connect(), waitFor(() => failed || client.state.startsWith("ready"))]);
    await waitFor(() => client.state.startsWith("ready"));
    for (let offset = 0; offset < pcm.length; offset += 3200) {
      client.send(Uint8Array.from(pcm.subarray(offset, offset + 3200)).buffer);
      await delay(100, undefined, { signal });
    }
    for (let i = 0; i < 10; i++) {
      client.send(new ArrayBuffer(3200));
      await delay(100, undefined, { signal });
    }
    await waitFor(() => result.length > 0 && result.length >= ends);
    return result.join(" ");
  } finally { client.close(); }
}
