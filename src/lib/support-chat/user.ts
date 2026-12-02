import { z } from "zod";
import { adminEmails, verifiedEmail } from "@/lib/admin/auth";
import { DAY_MS, utcDayStart } from "@/lib/admin/reporting";
import { getSettings, isWithinSupportHours } from "@/lib/admin/settings";
import { sendAdminNotice } from "@/lib/server/email-delivery";
import type { Env } from "@/lib/server/env";
import { ApiError } from "@/lib/server/http";
import { randomId } from "@/lib/server/util";

export const messageBody = z.string().trim().min(1).max(2000);
export const messageInput = z.object({ body: messageBody }).strict();
export const threadId = z.string().min(1).max(100);
export const threadStatus = z.enum(["open", "answered", "closed"]);
export const missingThread = () => new ApiError(404, "Support conversation not found", "not_found");

type Thread = { id: string; status: z.infer<typeof threadStatus> };
export type Message = { id: string; author: "user" | "admin"; body: string; createdAt: number };

export async function userSupport(env: Env, accountId: string, id?: string) {
  const thread = await env.DB.prepare(
    `SELECT id, status FROM support_threads WHERE user_id = ? AND (? IS NULL OR id = ?)
     ORDER BY (status <> 'closed') DESC, updated_at DESC, rowid DESC LIMIT 1`,
  ).bind(accountId, id ?? null, id ?? null).first<Thread>();
  if (id && !thread) throw missingThread();
  const settings = await getSettings(env);
  let messages: Message[] = [];
  if (thread) {
    await env.DB.prepare("UPDATE support_threads SET user_unread = 0 WHERE id = ? AND user_unread > 0")
      .bind(thread.id).run();
    messages = (await env.DB.prepare(
      `SELECT id, author, body, created_at AS createdAt FROM support_messages
       WHERE thread_id = ? ORDER BY created_at, rowid`,
    ).bind(thread.id).all<Message>()).results;
  }
  return { thread: thread && { ...thread, messages },
    hours: settings.supportHours, open: isWithinSupportHours(settings) };
}

export async function postUserMessage(
  env: Env, accountId: string, body: string, notify = sendAdminNotice, now = Date.now(),
) {
  const text = messageBody.parse(body);
  const day = utcDayStart(now);
  const withinLimit = `(SELECT COUNT(*) FROM support_threads t JOIN support_messages m ON m.thread_id = t.id
    WHERE t.user_id = ?1 AND m.author = 'user' AND m.created_at >= ?2 AND m.created_at < ?3) < 20`;
  // Both statements see the same daily count. A rejected send cannot leave an empty thread.
  const msgId = randomId("sm", 12);
  const [, inserted] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO support_threads (id, user_id, status, created_at, updated_at)
      SELECT ?4, ?1, 'open', ?5, ?5 WHERE ${withinLimit}
        AND NOT EXISTS (SELECT 1 FROM support_threads WHERE user_id = ?1 AND status <> 'closed')`)
      .bind(accountId, day, day + DAY_MS, randomId("st", 12), now),
    env.DB.prepare(`INSERT INTO support_messages (id, thread_id, author, body, created_at)
      SELECT ?4, id, 'user', ?5, ?6 FROM support_threads WHERE user_id = ?1 AND status <> 'closed' AND ${withinLimit}`)
      .bind(accountId, day, day + DAY_MS, msgId, text, now),
  ]) as { meta: { changes: number } }[];
  if (!inserted.meta.changes) throw new ApiError(429, "Daily support message limit reached", "rate_limited");
  try {
    const email = await verifiedEmail(env, accountId);
    await notify(env, adminEmails(env), "New Dossierly support message",
      [email ?? "Account without a verified email", Array.from(text).slice(0, 300).join(""), "https://dossierly.larinova.com/admin#support"]
        .join("\n\n"));
  } catch { /* The message is already saved, including its unread count. */ }
  return userSupport(env, accountId);
}
