import { chatApi, type ChatApi } from "../../assistant/chat-api";
import { skipHistoryPair } from "../../assistant/history";
import { originPageFor } from "../../assistant/page-context";
import { callBlock, type CallBlock } from "../../assistant/schema";
import type { ChatMessage } from "../../model/types";
import type { CapturedItem } from "../protocol";
import type { VoiceSession } from "./session";

/** One signed case scope for the entire call, even when the caller moves between pages. */
export class CallThread {
  private chat?: ChatApi;
  private threadId?: string;
  private started = 0;
  readonly shown: CallBlock["shown"] = [];

  constructor(private s: VoiceSession) {}

  async open(): Promise<ChatMessage[]> {
    const { env, ticket, snapshot } = this.s;
    const context = ticket.mila!;
    this.started = Date.now();
    if (context.sample) return [];
    if (!env.CASE_DO) throw new Error("Chat storage is unavailable");
    this.chat = chatApi(env.CASE_DO.get(env.CASE_DO.idFromName(ticket.u)));
    const threadId = context.threadId ?? (await this.chat.create({
      origin: "call", callSessionId: ticket.s,
      originPage: snapshot ? originPageFor(context.page, snapshot) : null, title: "Call with Mila",
    })).id;
    const messages = context.threadId ? await this.chat.history(threadId, 12) : [];
    this.threadId = threadId;
    this.s.emit({ t: "thread", threadId });
    return messages.flatMap((m, i) => {
      const adjacent = m.role === "user" ? messages[i + 1] : messages[i - 1];
      const user = m.role === "user" ? m.text : adjacent?.role === "user" ? adjacent.text : "";
      const answer = m.role === "assistant" ? m.text : adjacent?.role === "assistant" ? adjacent.text : "";
      return m.text.trim() && !skipHistoryPair(user, answer) ? [{ role: m.role, content: m.text }] : [];
    });
  }

  async save(captured: CapturedItem[], endedAt: number) {
    const { chat, threadId } = this;
    if (!chat || !threadId || !this.s.turns.some(t => t.who === "user")) return;
    const lines = this.s.turns.flatMap(({ who, text }) =>
      who === "official" ? [] : [{ who, text: text.slice(0, 500) }]).slice(-40);
    const block = callBlock.parse({
      type: "call", sessionId: this.s.ticket.s, startedAt: new Date(this.started).toISOString(),
      durationSec: Math.max(0, Math.floor((endedAt - this.started) / 1000)), lines, shown: this.shown.slice(-40),
      actions: captured.slice(-40).map(({ kind, title }) => ({ kind, title: title.slice(0, 200) })),
    });
    const subject = lines.find(line => line.who === "user")?.text.replace(/\s+/g, " ").trim().slice(0, 100);
    const message = { text: subject ? `Call with Mila — ${subject}` : "Call with Mila", blocks: [block] };
    const append = () => chat.appendNote(threadId, `call:${block.sessionId}`, message);
    await append().catch(append); // The same key covers a lost response after a successful commit.
  }
}
