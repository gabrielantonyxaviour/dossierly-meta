import "./assistant-nolive";
import { expect, it, vi } from "vitest";
import { attachVoiceSocket } from "@/lib/voice/server/socket";
import type { TwilioTransport } from "@/lib/voice/server/transport";

const state = vi.hoisted(() => ({ played: vi.fn(), transport: undefined as TwilioTransport | undefined }));
vi.mock("@/lib/voice/server/session", () => ({
  VoiceSession: class {
    speaker = { played: state.played };
    constructor(_env: object, _ticket: object, transport: TwilioTransport) { state.transport = transport; }
    start() {}
    finish() {}
  },
}));

it("acknowledges only the latest un-cleared playback mark on this phone stream", () => {
  const packets: Array<{ event: string; mark: { name: string } }> = [];
  const socket = Object.assign(new EventTarget(), {
    accept: vi.fn(), send: (data: string) => packets.push(JSON.parse(data)), close: vi.fn(),
  });
  const ticket = { u: "reader", s: "session_123", m: "phone", l: "pl", e: Date.now() + 60_000 };
  attachVoiceSocket(socket as unknown as WebSocket & { accept(): void }, new Headers({
    "x-voice-kind": "twilio", "x-voice-ticket": JSON.stringify(ticket),
  }), {}, () => {});
  const emit = (data: object) => socket.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(data) }));
  const ack = (name: string, streamSid = "media-1") => emit({ event: "mark", streamSid, mark: { name } });
  const finish = () => {
    state.transport!.event({ t: "audio_end", id: "utterance" });
    expect(packets.at(-1)?.event).toBe("mark");
    return packets.at(-1)!.mark.name;
  };
  try {
    emit({ event: "start", streamSid: "media-1" });
    const earlier = finish();
    const interrupted = finish();
    ack(earlier);
    state.transport!.clear();
    ack(interrupted);
    const latest = finish();
    ack(latest, "media-2");
    expect(state.played).not.toHaveBeenCalled();
    ack(latest);
    ack(latest);
    expect(state.played).toHaveBeenCalledOnce();
  } finally {
    socket.dispatchEvent(new Event("close"));
  }
});
