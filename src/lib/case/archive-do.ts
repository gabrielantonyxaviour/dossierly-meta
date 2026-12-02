import { z } from "zod";
import type { ChatRows } from "../assistant/chat-dump";
import { ApiError, errorResponse, requireBridge } from "../server/http";
import type { CaseRows } from "./store";

/*
 * The CaseDO side of deleting a case: export every row, clear the case only if nothing changed since the export,
 * and load an archive back into an empty case. Server-only: each call needs the bridge secret.
 */

export const ARCHIVE_PATH = "/internal/archive";
export type CaseDump = { v: 1; case: CaseRows; chat: ChatRows };

const row = z.record(z.string(), z.unknown());
export const caseDumpSchema = z.object({
  v: z.literal(1),
  case: z.object({
    items: z.array(z.object({ kind: z.string().max(40), id: z.string().max(200), json: z.string() })),
    singles: z.array(z.object({ key: z.string().max(80), json: z.string() })),
  }),
  chat: z.object({ chat_threads: z.array(row), chat_messages: z.array(row), chat_drafts: z.array(row) }),
});

export type ArchiveOps = {
  dump(): CaseDump;
  /** Erase every row and alarm, leaving a working, empty (not retired) case. */
  reset(): Promise<void>;
  load(dump: CaseDump): void;
  /** Runs with no other request touching the object (blockConcurrencyWhile in the DO). */
  exclusive<T>(fn: () => Promise<T>): Promise<T>;
};

export async function digestDump(dump: CaseDump): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(dump));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function handleArchive(req: Request, secret: string, ops: ArchiveOps): Promise<Response> {
  try {
    requireBridge(req, { BRIDGE_SECRET: secret });
    if (req.method !== "POST") throw new ApiError(405, "Use POST", "method_not_allowed");
    const action = new URL(req.url).pathname.slice(ARCHIVE_PATH.length + 1);
    if (action === "export") {
      const dump = ops.dump();
      return Response.json({ dump, digest: await digestDump(dump) });
    }
    if (action === "clear") {
      const { digest } = z.object({ digest: z.string().regex(/^[0-9a-f]{64}$/) }).parse(await req.json());
      await ops.exclusive(async () => {
        if ((await digestDump(ops.dump())) !== digest) {
          throw new ApiError(409, "The case changed while it was being deleted. Try again.", "case_changed");
        }
        await ops.reset();
      });
      return Response.json({ ok: true });
    }
    if (action === "load") {
      const dump = caseDumpSchema.parse(await req.json()) as CaseDump;
      await ops.exclusive(async () => {
        await ops.reset();
        ops.load(dump);
      });
      return Response.json({ ok: true });
    }
    throw new ApiError(404, "Not found", "not_found");
  } catch (error) {
    return errorResponse(error);
  }
}
