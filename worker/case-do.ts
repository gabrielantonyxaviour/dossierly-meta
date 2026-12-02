import { DurableObject } from "cloudflare:workers";
import { handleCaseRequest } from "../src/lib/case/handler";
import { CaseStore } from "../src/lib/case/store";
import { ChatStore } from "../src/lib/assistant/store";
import { DELETE_ALL_PATH, RETIRE_CASE_HEADER, handleDeleteAll } from "../src/lib/server/do-delete";
import { ARCHIVE_PATH, handleArchive } from "../src/lib/case/archive-do";
import { dumpChat, loadChat } from "../src/lib/assistant/chat-dump";

/** One per person (the holder keeps idFromName(accountId)): the server-side case in SQLite. Logic lives in src/lib/case. */
export class CaseDO extends DurableObject<Record<string, unknown>> {
  private store: CaseStore;
  private chat: ChatStore;

  constructor(ctx: DurableObjectState, env: Record<string, unknown>) {
    super(ctx, env);
    this.store = this.openStore();
    this.chat = this.openChat();
  }

  private sql() {
    const { storage } = this.ctx;
    return {
      exec: (q: string, ...b: unknown[]) => storage.sql.exec(q, ...(b as never[])).toArray() as never,
      transactionSync: <T>(fn: () => T) => storage.transactionSync(fn),
    };
  }

  private openStore() {
    return new CaseStore(this.sql());
  }

  /** Mila's chats share this object's SQLite; they are erased with the case. */
  private openChat() {
    return new ChatStore(this.sql(), () => this.store.isRetired());
  }

  private async wipe() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.store = this.openStore();
    this.chat = this.openChat();
  }

  fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path.startsWith(`${ARCHIVE_PATH}/`)) {
      return handleArchive(request, String(this.env.BRIDGE_SECRET ?? ""), {
        dump: () => ({ v: 1, case: this.store.dump(), chat: dumpChat(this.sql()) }),
        reset: () => this.wipe(),
        load: (d) => { this.store.load(d.case); loadChat(this.sql(), d.chat); },
        exclusive: (fn) => this.ctx.blockConcurrencyWhile(fn),
      });
    }
    if (path === DELETE_ALL_PATH) {
      return handleDeleteAll(request, { BRIDGE_SECRET: String(this.env.BRIDGE_SECRET ?? "") }, () =>
        this.ctx.blockConcurrencyWhile(async () => {
          await this.wipe();
          if (request.headers.get(RETIRE_CASE_HEADER) === "1") this.store.retire();
        }));
    }
    return handleCaseRequest(this.store, request, this.chat);
  }
}
