import type { Env } from "@/lib/server/env";
import { randomId } from "@/lib/server/util";

export type AuditAction =
  | "whitelist.add" | "whitelist.remove" | "whitelist.used"
  | "promo.add" | "promo.disable" | "promo.used"
  | "trial.add" | "trial.remove" | "trial.disable" | "trial.started"
  | "support.reply" | "support.close" | "support.reopen" | "support.read" | "settings.update"
  | "admin.denied";

export type AuditEvent = { id: string; at: string; actor: string; action: AuditAction; subject: string; detail: string };

export function auditStatement(
  env: Env, actor: string, action: AuditAction, subject: string, detail = "", now = Date.now(), onlyIfChanged = false,
) {
  const condition = onlyIfChanged ? " WHERE changes() > 0" : "";
  return env.DB.prepare(`INSERT INTO audit_log (id, at, actor, action, subject, detail) SELECT ?, ?, ?, ?, ?, ?${condition}`)
    .bind(randomId("au", 12), now, actor, action, subject.slice(0, 300), detail.slice(0, 600));
}

export async function writeAudit(
  env: Env, actor: string, action: AuditAction, subject: string, detail = "", now = Date.now(),
): Promise<void> {
  await auditStatement(env, actor, action, subject, detail, now).run();
}

/** Newest first. */
export async function listAudit(env: Env, limit = 100): Promise<AuditEvent[]> {
  const { results } = await env.DB.prepare("SELECT id, at, actor, action, subject, detail FROM audit_log ORDER BY at DESC, rowid DESC LIMIT ?")
    .bind(limit).all<{ id: string; at: number; actor: string; action: AuditAction; subject: string; detail: string }>();
  return results.map((r) => ({ ...r, at: new Date(r.at).toISOString() }));
}
