import { ApiError } from "@/lib/server/http";
import type { LetterDelivery } from "./source-letter";
import type { CitedDeadline } from "../look/types";
import { getEnv, type Env, type DOStubLike } from "@/lib/server/env";
import { DELETE_ALL_PATH, RETIRE_CASE_HEADER, deleteAllFromStub, handleDeleteAll } from "@/lib/server/do-delete";
import { handleCaseRequest } from "./handler";
import { memorySql } from "./memory-sql";
import { CaseStore, type SqlLike } from "./store";
import { ARCHIVE_PATH, handleArchive } from "./archive-do";
import { dumpChat, loadChat } from "../assistant/chat-dump";
import { ChatStore } from "../assistant/store";
import { localChatSql } from "../assistant/local-sql";
import type { Collection, CaseItemMap, CaseSnapshot, Facts, Profile } from "./types";
import type { ResidenceAction } from "../residence/actions";

export class CaseClientError extends ApiError {}

type DevCase = { store: CaseStore; chat: ChatStore; chatSql: SqlLike };
const dev = globalThis as unknown as { __caseDev?: Map<string, DevCase> };

function openDev(): DevCase {
  const store = new CaseStore(memorySql());
  const chatSql = localChatSql();
  return { store, chat: new ChatStore(chatSql, () => store.isRetired()), chatSql };
}

/** Stub for a user's CaseDO. Without the CASE_DO binding, non-production falls back to in-process memory. */
export function caseStub(userId: string, env: Env = getEnv()): DOStubLike {
  if (env.CASE_DO) return env.CASE_DO.get(env.CASE_DO.idFromName(userId));
  if (env.APP_ENV === "production") throw new CaseClientError(503, "Case storage is unavailable", "case_unavailable");
  const stores = (dev.__caseDev ??= new Map());
  let entry = stores.get(userId);
  if (!entry) stores.set(userId, (entry = openDev()));
  const s = entry;
  return { fetch: (input, init) => {
    const req = new Request(input, init);
    if (new URL(req.url).pathname.startsWith(`${ARCHIVE_PATH}/`)) {
      const current = () => stores.get(userId) ?? s;
      return handleArchive(req, String(env.BRIDGE_SECRET ?? ""), {
        dump: () => ({ v: 1, case: current().store.dump(), chat: dumpChat(current().chatSql) }),
        reset: async () => { stores.set(userId, openDev()); },
        load: (d) => { current().store.load(d.case); loadChat(current().chatSql, d.chat); },
        exclusive: (fn) => fn(),
      });
    }
    if (new URL(req.url).pathname === DELETE_ALL_PATH) {
      return handleDeleteAll(req, env, async () => {
        stores.delete(userId);
        if (req.headers.get(RETIRE_CASE_HEADER) === "1") {
          const retired = openDev();
          retired.store.retire();
          stores.set(userId, retired);
        }
      });
    }
    return handleCaseRequest(s.store, req, s.chat);
  } };
}

export async function deleteCaseData(env: Env, userId: string): Promise<void> {
  await deleteAllFromStub(env, caseStub(userId, env), "case", userId.includes("~"));
}

export interface CaseClient {
  snapshot(): Promise<CaseSnapshot>;
  recordLetterDelivery(input: LetterDelivery): Promise<{ deadline: CitedDeadline & { id: string } }>;
  applyResidenceAction(action: ResidenceAction): Promise<CaseSnapshot>;
  patchProfile(patch: unknown): Promise<Profile>;
  patchFacts(patch: unknown): Promise<Facts>;
  list<K extends Collection>(kind: K): Promise<CaseItemMap[K][]>;
  create<K extends Collection>(kind: K, input: unknown): Promise<CaseItemMap[K]>;
  patch<K extends Collection>(kind: K, id: string, patch: unknown): Promise<CaseItemMap[K]>;
  remove(kind: Collection, id: string): Promise<void>;
}

export function caseClient(userId: string, env: Env = getEnv()): CaseClient {
  const call = async <T>(path: string, method = "GET", body?: unknown): Promise<T> => {
    const res = await caseStub(userId, env).fetch(`https://case.do/${path}`, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    if (!res.ok) throw new CaseClientError(res.status, data.error ?? "Case request failed", data.code);
    return data as T;
  };
  return {
    snapshot: () => call("snapshot"),
    recordLetterDelivery: (input) => call("letter-delivery", "POST", input),
    applyResidenceAction: (action) => call("residence", "POST", action),
    patchProfile: (p) => call("profile", "PATCH", p),
    patchFacts: (p) => call("facts", "PATCH", p),
    list: (k) => call(k),
    create: (k, i) => call(k, "POST", i),
    patch: (k, id, p) => call(`${k}/${encodeURIComponent(id)}`, "PATCH", p),
    remove: async (k, id) => void (await call(`${k}/${encodeURIComponent(id)}`, "DELETE")),
  };
}

export async function seedPersonProfile(env: Env, key: string, profile: Pick<Profile, "fullName" | "permitType">) {
  const res = await caseStub(key, env).fetch("https://case.do/internal/seed-profile", {
    method: "POST", body: JSON.stringify(profile),
  });
  if (!res.ok) throw new CaseClientError(503, "Could not open this case", "case_unavailable");
}

export async function removeLegacyHouseholdMember(env: Env, accountId: string, legacyProfileId: string) {
  const res = await caseStub(accountId, env).fetch("https://case.do/internal/remove-member", {
    method: "POST", body: JSON.stringify(legacyProfileId),
  });
  if (!res.ok) throw new CaseClientError(503, "Could not update the household", "case_unavailable");
}
