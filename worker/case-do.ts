import { DurableObject } from "cloudflare:workers";
import { handleCaseRequest } from "../src/lib/case/handler";
import { CaseStore } from "../src/lib/case/store";
import { ChatStore } from "../src/lib/assistant/store";
import { DELETE_ALL_PATH, RETIRE_CASE_HEADER, handleDeleteAll } from "../src/lib/server/do-delete";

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

  fetch(request: Request): Promise<Response> {
    if (new URL(request.url).pathname === DELETE_ALL_PATH) {
      return handleDeleteAll(request, { BRIDGE_SECRET: String(this.env.BRIDGE_SECRET ?? "") }, () =>
        this.ctx.blockConcurrencyWhile(async () => {
          await this.ctx.storage.deleteAlarm();
          await this.ctx.storage.deleteAll();
          this.store = this.openStore();
          this.chat = this.openChat();
          if (request.headers.get(RETIRE_CASE_HEADER) === "1") this.store.retire();
        }));
    }
    return handleCaseRequest(this.store, request, this.chat);
  }
}
