import "./assistant-nolive";
import { afterEach, expect, it, vi } from "vitest";
import { Microphone } from "@/lib/voice/server/microphone";
import { voiceFixture } from "./mila-voice-fixtures";

afterEach(() => vi.restoreAllMocks());

it("creates the thread after ready and saves one recap across concurrent ends", async () => {
  const { chat, create, events, replies } = await voiceFixture();
  const gate = Promise.withResolvers<void>();
  vi.mocked(Microphone.prototype.connect).mockReturnValue(gate.promise);
  const session = create();
  const opening = session.start();
  await vi.waitFor(() => expect(Microphone.prototype.connect).toHaveBeenCalled());
  expect(await chat.list()).toEqual([]);
  gate.resolve();
  await opening;
  await vi.waitFor(() => expect(replies).toHaveBeenCalledTimes(1));
  expect(events.slice(0, 2).map(e => e.t)).toEqual(["ready", "thread"]);
  const [thread] = await chat.list();
  expect(thread.origin).toBe("call");
  session.onClientText(JSON.stringify({ t: "text", text: "What about my letter?" }));
  await vi.waitFor(() => expect(replies).toHaveBeenCalledTimes(2));
  await Promise.all([session.finish("user_ended"), session.finish("socket_closed")]);
  const { messages } = await chat.messages(thread.id);
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({ role: "assistant", blocks: [{ type: "call", sessionId: session.ticket.s,
    lines: [{ who: "agent", text: "Hello." }, { who: "user", text: "What about my letter?" },
      { who: "agent", text: "Hello." }], actions: [], shown: [] }] });
});

it("seeds the first reply with the most recent twelve messages and skips a greeting-only recap", async () => {
  const { chat, create, replies } = await voiceFixture();
  const thread = await chat.create({ origin: "page", originPage: null });
  for (let i = 0; i < 7; i++)
    await chat.appendTurn(thread.id, i, { text: `Letter question ${i}` }, { text: `Letter answer ${i}` });
  const session = create(thread.id);
  await session.start();
  await vi.waitFor(() => expect(replies).toHaveBeenCalled());
  const history = replies.mock.calls[0][1].messages.slice(0, -1);
  expect(history).toHaveLength(12);
  expect(history[0]).toEqual({ role: "user", content: "Letter question 1" });
  expect(history.at(-1)).toEqual({ role: "assistant", content: "Letter answer 6" });
  await session.finish("time_limit");
  expect((await chat.messages(thread.id)).messages).toHaveLength(14);
});
