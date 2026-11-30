import { LOCALES } from "../i18n/locales";
import type { ToolMessage } from "../model/anthropic-tools";
import { LINE_KEYS, resolverFor } from "./fixed-lines";
import { isAdviceAsk } from "./guards/g2-advice";
import type { HistoryMessage } from "./schema";
import { letterFields } from "./tools/letter-fields";
import type { ReadToolCtx } from "./tools/types";

/** Older chats lack a refusal marker. Recognise their saved boundary reply before either half is replayed. */
export function modelHistory(history: HistoryMessage[], ctx: ReadToolCtx): ToolMessage[] {
  const readDocs = new Set<string>();
  const mask = (value: string) => ctx.masker.mask(value);
  const result: ToolMessage[] = [];
  for (let i = 0; i < history.length - 1; i++) {
    const user = history[i]!;
    const answer = history[i + 1]!;
    if (user.role !== "user" || answer.role !== "assistant") continue;
    if (skipHistoryPair(user.text, answer.text)) continue;
    const text = mask(user.text);
    ctx.ledger.addUserText(text);
    for (const id of [...(answer.documents ?? []), ...(answer.letterId ? [answer.letterId] : [])]) readDocs.add(id);
    result.push({ role: "user", content: text }, { role: "assistant", content: mask(answer.text) });
  }
  for (const doc of ctx.snapshot.documents) if (readDocs.has(doc.id)) letterFields(doc, ctx);
  return result;
}

function legacyBoundary(text: string) {
  const lines = text.split("\n");
  return lines.length === 4 && LOCALES.some((l) => lines[1] === `- ${resolverFor(l)(LINE_KEYS.canDo1)}`);
}

/** Never replay an advice request or its boundary reply from a legacy thread. */
export function skipHistoryPair(user: string, assistant: string) {
  return isAdviceAsk(user) || legacyBoundary(assistant);
}
