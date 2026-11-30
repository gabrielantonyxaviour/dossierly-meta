/* How the API routes reach a person's chats: the same Durable Object stub caseClient uses, under /chat/*. */
import { caseStub } from "../case/client";
import { getEnv, type Env } from "../server/env";
import { chatApi, type ChatApi } from "./chat-api";
export type { ChatApi } from "./chat-api";

export function chatClient(userId: string, env: Env = getEnv()): ChatApi {
  return chatApi(caseStub(userId, env));
}
