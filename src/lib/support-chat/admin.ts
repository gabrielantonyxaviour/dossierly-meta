import { z } from "zod";
import { auditStatement } from "@/lib/admin/audit";
import { accountPlanSql } from "@/lib/admin/reporting";
import type { AssistantPlan } from "@/lib/assistant/limits";
import type { Env } from "@/lib/server/env";
import { ApiError } from "@/lib/server/http";
import { randomId } from "@/lib/server/util";
import { messageBody, missingThread, threadStatus, type Message } from "./user";

export const statusFilter = z.union([threadStatus, z.literal("all")]);
export const supportAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reply"), body: messageBody }).strict(),
  z.object({ action: z.literal("close") }).strict(),
  z.object({ action: z.literal("reopen") }).strict(),
]);

type Summary = {
  id: string; email: string | null; plan: AssistantPlan; status: z.infer<typeof threadStatus>; preview: string;
  messageCount: number; adminUnread: number; userUnread: number; createdAt: number; updatedAt: number;
  lastUserAt: number | null; lastAdminAt: number | null;
};
const summary = `SELECT t.id, i.email, ${accountPlanSql} AS plan, t.status,
  (SELECT substr(m.body, 1, 120) FROM support_messages m WHERE m.thread_id = t.id
   ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS preview,
  (SELECT COUNT(*) FROM support_messages m WHERE m.thread_id = t.id) AS messageCount,
  t.admin_unread AS adminUnread, t.user_unread AS userUnread, t.created_at AS createdAt, t.updated_at AS updatedAt,
  t.last_user_at AS lastUserAt, t.last_admin_at AS lastAdminAt
  FROM support_threads t JOIN users u ON u.id = t.user_id
  LEFT JOIN email_identities i ON i.user_id = u.id AND i.verified_at IS NOT NULL`;

export async function listThreads(env: Env, status: z.infer<typeof statusFilter>) {
  const where = status === "all" ? "" : " WHERE t.status = ?2";
  const { results } = await env.DB.prepare(summary + where + " ORDER BY t.updated_at DESC, t.rowid DESC LIMIT 100")
    .bind(Date.now(), ...(status === "all" ? [] : [status])).all<Summary>();
  return { threads: results };
}

export async function threadDetail(env: Env, actor: string, id: string) {
  await env.DB.batch([
    env.DB.prepare("UPDATE support_threads SET admin_unread = 0 WHERE id = ? AND admin_unread > 0").bind(id),
    auditStatement(env, actor, "support.read", id, "", Date.now(), true),
  ]);
  const thread = await env.DB.prepare(summary + " WHERE t.id = ?2").bind(Date.now(), id).first<Summary>();
  if (!thread) throw missingThread();
  const { results: messages } = await env.DB.prepare(
    `SELECT id, author, admin_email AS adminEmail, body, created_at AS createdAt
     FROM support_messages WHERE thread_id = ? ORDER BY created_at, rowid`,
  ).bind(id).all<Message & { adminEmail: string | null }>();
  return { ...thread, messages };
}

export async function changeThread(env: Env, actor: string, id: string, input: z.infer<typeof supportAction>) {
  const now = Date.now();
  const change = input.action === "reply"
    ? env.DB.prepare(`INSERT INTO support_messages (id, thread_id, author, admin_email, body, created_at)
        SELECT ?, id, 'admin', ?, ?, ? FROM support_threads WHERE id = ? AND status <> 'closed'`)
      .bind(randomId("sm", 12), actor, input.body, now, id)
    : env.DB.prepare(`UPDATE OR IGNORE support_threads SET status = ?, updated_at = ? WHERE id = ?`)
      .bind(input.action === "close" ? "closed" : "open", now, id);
  const audit = auditStatement(env, actor, `support.${input.action}`, id, "", now, true);
  const [result] = await env.DB.batch([change, audit]) as { meta: { changes: number } }[];
  if (!result.meta.changes) {
    if (!await env.DB.prepare("SELECT id FROM support_threads WHERE id = ?").bind(id).first()) throw missingThread();
    throw new ApiError(409, input.action === "reply" ? "Reopen this conversation before replying."
      : "This account already has an active conversation.", "thread_conflict");
  }
  return threadDetail(env, actor, id);
}
