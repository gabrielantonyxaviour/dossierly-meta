import { acceptsMail, canReceive } from "./eligibility";
import { ApiError } from "../server/http";
import type { Env } from "../server/env";

export type InboundEnv = Env & { INBOUND_MAIL_DOMAIN?: string; INBOUND_POOL?: string };
export const DEFAULT_DOMAIN = "in.larinova.com";
/** No 0/o/1/l/i: easy to read aloud or retype. */
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const LOCAL = /^case-[a-z0-9]{10}$/;
export const domainOf = (env: InboundEnv) => (env.INBOUND_MAIL_DOMAIN?.trim().toLowerCase() || DEFAULT_DOMAIN);
export const addressOf = (env: InboundEnv, local: string) => `${local}@${domainOf(env)}`;

export function generateLocalPart(): string {
  const bytes = new Uint8Array(10);
  let s = "";
  while (s.length < 10) {
    crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte < 248) s += ALPHABET[byte % 31];
      if (s.length === 10) break;
    }
  }
  return `case-${s}`;
}

type Row = {
  local_part: string; created_at: number; rotated_at: number | null;
  confirm_code: string | null; confirm_link: string | null; confirm_at: number | null;
};
const view = (env: InboundEnv, r: Row) => ({
  address: addressOf(env, r.local_part), createdAt: r.created_at, rotatedAt: r.rotated_at,
  forwardingConfirmation: r.confirm_at && (r.confirm_code || r.confirm_link)
    ? { code: r.confirm_code, link: r.confirm_link, receivedAt: r.confirm_at } : null,
});
const select = (env: InboundEnv, accountId: string, personId: string) =>
  env.DB.prepare(`SELECT * FROM inbound_addresses WHERE account_id = ?1 AND person_id = ?2 AND ${acceptsMail}`)
    .bind(accountId, personId).first<Row>();

const available = `SELECT local_part FROM inbound_pool WHERE claimed_by IS NULL
  AND local_part NOT IN (SELECT local_part FROM inbound_retired)
  AND local_part NOT IN (SELECT local_part FROM inbound_addresses) ORDER BY local_part LIMIT 1`;

async function assign(env: InboundEnv, accountId: string, personId: string, now: number, old?: string) {
  const pooled = env.INBOUND_POOL === "on";
  const candidate = pooled ? available : "SELECT ?4 AS local_part";
  const args: unknown[] = [accountId, personId, now];
  if (!pooled) args.push(generateLocalPart());
  const source = `WITH candidate AS (${candidate})`;
  const accepted = `local_part NOT IN (SELECT local_part FROM inbound_retired) AND ${acceptsMail}`;
  const sql = old
    ? `${source} UPDATE OR IGNORE inbound_addresses SET local_part = (SELECT local_part FROM candidate),
         rotated_at = ?3, confirm_code = NULL, confirm_link = NULL, confirm_at = NULL
         WHERE account_id = ?1 AND person_id = ?2 AND local_part = ?${args.length + 1}
         AND EXISTS (SELECT 1 FROM candidate WHERE ${accepted})`
    : `${source} INSERT OR IGNORE INTO inbound_addresses(account_id, person_id, local_part, created_at)
         SELECT ?1, ?2, local_part, ?3 FROM candidate WHERE ${accepted}`;
  if (old) args.push(old);
  const writes = [env.DB.prepare(sql).bind(...args)];
  if (old) {
    writes.push(env.DB.prepare(`INSERT OR IGNORE INTO inbound_retired(local_part, account_id, retired_at)
      SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM inbound_addresses
        WHERE account_id = ?2 AND person_id = ?4 AND local_part <> ?1)`).bind(old, accountId, now, personId));
  }
  if (pooled) {
    writes.push(env.DB.prepare(`UPDATE inbound_pool SET claimed_by = ?1, person_id = ?2, claimed_at = ?3
      WHERE claimed_by IS NULL AND local_part = (
        SELECT local_part FROM inbound_addresses WHERE account_id = ?1 AND person_id = ?2)`)
      .bind(accountId, personId, now));
  }
  await env.DB.batch(writes);
}

async function address(env: InboundEnv, accountId: string, personId: string, now: number, rotate: boolean) {
  const old = await select(env, accountId, personId);
  if (!rotate && old) return view(env, old);
  for (let i = 0; i < 5; i++) {
    await assign(env, accountId, personId, now, old?.local_part);
    const row = await select(env, accountId, personId);
    if (row && row.local_part !== old?.local_part) return view(env, row);
    if (!(await canReceive(env, accountId, personId))) {
      throw new ApiError(403, "This person does not belong to your account", "not_your_person");
    }
    if (env.INBOUND_POOL === "on") {
      throw new ApiError(503, "Forwarding addresses are not available right now. Try again later.", "address_pool_empty");
    }
  }
  throw new ApiError(503, "Could not assign the forwarding address. Try again.", "address_unavailable");
}

/** The person's forwarding address, created on first use. */
export function getOrCreateAddress(env: InboundEnv, accountId: string, now = Date.now(), personId = "me") {
  return address(env, accountId, personId, now, false);
}
export function rotateAddress(env: InboundEnv, accountId: string, now = Date.now(), personId = "me") {
  return address(env, accountId, personId, now, true);
}

/** Permanently retire live addresses and all pool claims, including old orphaned claims. */
function retire(env: InboundEnv, accountId: string, now: number, personId?: string) {
  const scope = personId === undefined ? "" : " AND person_id = ?";
  const ids = personId === undefined ? [accountId] : [accountId, personId];
  return env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO inbound_retired (local_part, account_id, retired_at)
      SELECT local_part, account_id, ? FROM inbound_addresses WHERE account_id = ?${scope}`).bind(now, ...ids),
    env.DB.prepare(`INSERT OR IGNORE INTO inbound_retired (local_part, account_id, retired_at)
      SELECT local_part, claimed_by, ? FROM inbound_pool WHERE claimed_by = ?${scope}`).bind(now, ...ids),
    env.DB.prepare(`DELETE FROM inbound_pool WHERE claimed_by = ?${scope}`).bind(...ids),
    env.DB.prepare(`DELETE FROM inbound_addresses WHERE account_id = ?${scope}`).bind(...ids),
  ]);
}
export const retireAccountAddress = (env: InboundEnv, accountId: string, now = Date.now()) =>
  retire(env, accountId, now);
export const retirePersonAddress = (env: InboundEnv, accountId: string, personId: string, now = Date.now()) =>
  retire(env, accountId, now, personId);

export async function personForRecipient(env: InboundEnv, recipient: string) {
  const [local, domain, ...rest] = recipient.trim().toLowerCase().replace(/^<|>$/g, "").split("@");
  if (!local || rest.length || domain !== domainOf(env) || !LOCAL.test(local)) return null;
  return env.DB.prepare(`SELECT account_id AS accountId, person_id AS personId, local_part AS local
    FROM inbound_addresses a WHERE local_part = ? AND NOT EXISTS
      (SELECT 1 FROM account_deletions d WHERE d.account_id = a.account_id)
    AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = a.account_id AND u.erasing_people = 1)
    AND (person_id = 'me' OR EXISTS
      (SELECT 1 FROM people p WHERE p.user_id = a.account_id AND p.id = a.person_id AND p.state = 'active'))`)
    .bind(local).first<{ accountId: string; personId: string; local: string }>();
}

export async function accountForRecipient(env: InboundEnv, recipient: string): Promise<string | null> {
  return (await personForRecipient(env, recipient))?.accountId ?? null;
}
