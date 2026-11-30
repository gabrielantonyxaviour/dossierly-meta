import { WebSocket as NodeSocket } from "undici";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { openaiStt } from "../../src/lib/voice/providers/openai-stt";
import type { OpenReaderSocket } from "../../src/lib/voice/providers/reader-socket";

const diagnostic = z.object({
  type: z.literal("error"), error: z.object({ code: z.string().regex(/^[\w.-]{1,80}$/) }),
});

export const openSocket = async (
  url: string, headers: Record<string, string>, signal: AbortSignal, report?: (code: string) => void,
): ReturnType<OpenReaderSocket> => {
  signal.throwIfAborted();
  const auth = new Headers(headers);
  auth.delete("upgrade"); // Undici supplies its own RFC 6455 handshake headers.
  const ws = new NodeSocket(url.replace(/^https:/, "wss:"), { headers: Object.fromEntries(auth) });
  await new Promise<void>((resolve, reject) => {
    const stop = () => { ws.close(); reject(new Error("WebSocket upgrade failed or timed out")); };
    const opened = () => { signal.removeEventListener("abort", stop); resolve(); };
    ws.addEventListener("error", stop, { once: true });
    ws.addEventListener("open", opened, { once: true });
    signal.addEventListener("abort", stop, { once: true });
  });
  ws.addEventListener("message", event => {
    if (typeof event.data !== "string") return;
    try {
      const result = diagnostic.safeParse(JSON.parse(event.data));
      if (result.success) {
        report?.(result.data.error.code);
        console.error("OpenAI socket error", result.data.error.code);
      }
    } catch { /* provider validates every event */ }
  });
  return ws as unknown as WebSocket;
};

export async function liveTranscript(env: object, pcm: Buffer, lang: string) {
  const signal = AbortSignal.timeout(45_000);
  let commits = 0;
  let failed = false;
  const finals: string[] = [];
  const client = openaiStt(env, async (url, init) => {
    const ws = await openSocket(url, Object.fromEntries(new Headers(init?.headers)), signal);
    const send = ws.send.bind(ws);
    // A clip may contain several VAD endpoints. Wait for the final for each committed buffer.
    const socket = Object.assign(ws, { accept() {}, send(packet: string) {
      if (JSON.parse(packet).type === "input_audio_buffer.commit") commits++;
      send(packet);
    } });
    return Object.assign(new Response(null), { webSocket: socket });
  }).live({ languageBias: [lang], keywords: [] }, {
    onSpeechStart() {}, onSpeechEnd() {}, onPartial() {},
    onFinal(text) { finals.push(text); },
    onError() { failed = true; }, onClose() { failed = true; },
  });

  const waitFor = async (ready: () => boolean) => {
    while (!ready()) {
      if (failed) throw new Error("Live transcription interrupted");
      await delay(20, undefined, { signal });
    }
  };
  try {
    await client.connect();
    await waitFor(() => client.state === "ready");
    for (let offset = 0; offset < pcm.length; offset += 1280) {
      client.send(Uint8Array.from(pcm.subarray(offset, offset + 1280)).buffer);
    }
    client.send(new ArrayBuffer(16_000)); // 500 ms of silence triggers the production detector.
    if (!commits) throw new Error("No voice activity detected");
    await waitFor(() => finals.length === commits);
    return finals.join(" ");
  } finally {
    client.close();
  }
}
