import { z } from "zod";
import { caseKey } from "../people/identity";
import { callsEnabledFor, accountEmail } from "../voice/server/twilio";
import type { ConnectionsEnv } from "../server/connections/types";
import type { MessageBody } from "../onboarding/inbox";
import { defaultDeps } from "../watch/tick";
import { processMessage } from "../watch/process";
import type { Deps } from "../watch/types";
import { personForRecipient, type InboundEnv } from "./address";
import { parseInbound } from "./parse";

export const MAX_RAW_BYTES = 20 * 1024 * 1024;
export type InboundMessage = {
  to: string; from: string; raw: ReadableStream<Uint8Array>; rawSize: number; setReject(reason: string): void;
};
export type InboundResult = {
  status: "rejected" | "confirmation" | "processed" | "duplicate" | "failed"; reason?: string;
};
type Env = ConnectionsEnv & InboundEnv;
type Recipient = { accountId: string; personId: string };
const blobKey = ({ accountId, personId }: Recipient, key: string) => `inbound/${caseKey(accountId, personId)}/${key}.json`;
const storedMessage = z.object({
  id: z.string().regex(/^inb_[a-f0-9]{32}$/), from: z.string(), subject: z.string(),
  receivedAt: z.iso.datetime(), text: z.string(), images: z.array(z.string()),
  attachments: z.array(z.object({ id: z.string(), name: z.string(), mime: z.string(), size: z.number() })),
});

/** Read at most MAX_RAW_BYTES; a message that lies about its size is cut off and rejected. */
async function readRaw(stream: ReadableStream<Uint8Array>): Promise<ArrayBuffer | null> {
  const reader = stream.getReader(); const chunks: Uint8Array[] = []; let n = 0;
  for (;;) {
    const part = await reader.read(); if (part.done) break;
    n += part.value.byteLength;
    if (n > MAX_RAW_BYTES) { await reader.cancel(); return null; }
    chunks.push(part.value);
  }
  const out = new Uint8Array(n); let i = 0; for (const c of chunks) { out.set(c, i); i += c.byteLength; }
  return out.buffer;
}

async function run(
  env: Env, deps: Deps, recipient: Recipient, body: MessageBody, read: Deps["read"] = async () => body,
) {
  const { accountId, personId } = recipient;
  const email = await accountEmail(env, accountId).catch(() => null);
  const ctx = { accountId, userId: caseKey(accountId, personId), personId, since: 0,
    demo: callsEnabledFor(env, email), email };
  return processMessage(env, { ...deps, read }, ctx, body.id);
}

export async function handleInbound(env: Env, msg: InboundMessage, deps: Deps = defaultDeps): Promise<InboundResult> {
  const reject = (reason: string): InboundResult => { msg.setReject(reason); return { status: "rejected", reason }; };
  if (msg.rawSize > MAX_RAW_BYTES) return reject("Message too large (20 MB limit).");
  const recipient = await personForRecipient(env, msg.to);
  if (!recipient) return reject("Unknown recipient.");
  const raw = await readRaw(msg.raw);
  if (!raw) return reject("Message too large (20 MB limit).");
  let parsed;
  try { parsed = await parseInbound(raw, Date.now()); } catch { return reject("Could not read this message."); }
  if (parsed.confirmation) {
    const res = await env.DB.prepare(`UPDATE inbound_addresses SET confirm_code = ?, confirm_link = ?, confirm_at = ?
      WHERE account_id = ? AND person_id = ? AND local_part = ?`).bind(parsed.confirmation.code,
      parsed.confirmation.link, Date.now(), recipient.accountId, recipient.personId, recipient.local).run();
    return res.meta?.changes ? { status: "confirmation" } : reject("Unknown recipient.");
  }
  const key = blobKey(recipient, parsed.key);
  try {
    const item = await run(env, deps, recipient, parsed.body, async () => {
      // A duplicate must never overwrite the original retry copy.
      // Processing can still succeed when R2 is unavailable because the email is in memory.
      await env.BLOBS.put(key, JSON.stringify(parsed.body)).catch(() => undefined);
      if (!(await personForRecipient(env, msg.to))) {
        await env.BLOBS.delete(key);
        throw new Error("Recipient retired");
      }
      return parsed.body;
    });
    if (!item) return { status: "duplicate" };
    return item.error ? { status: "failed", reason: item.error } : { status: "processed" };
  } catch { return { status: "failed", reason: "internal" }; }
}

/** Retry forwarded mail from its own case's copy, bounded per tick and by the watcher's claim limit. */
export async function retryInbound(env: Env, deps: Deps = defaultDeps, limit = 3): Promise<number> {
  const rows = await env.DB.prepare(`SELECT account_id AS accountId, person_id AS personId, message_id
    FROM watch_messages w WHERE message_id GLOB 'inb_*' AND status = 'failed' AND attempts < 3 AND called_at IS NULL
    AND (person_id = 'me' OR EXISTS (SELECT 1 FROM people p
      WHERE p.user_id = w.account_id AND p.id = w.person_id AND p.state = 'active'))
    ORDER BY claimed_at ASC LIMIT ?`).bind(limit).all<Recipient & { message_id: string }>();
  let n = 0;
  for (const r of rows.results) {
    const blob = await env.BLOBS.get(blobKey(r, r.message_id)).catch(() => null);
    if (!blob) continue;
    try {
      const body = storedMessage.parse(JSON.parse(new TextDecoder().decode(await blob.arrayBuffer())));
      if (body.id !== r.message_id) continue;
      await run(env, deps, r, body);
      n++;
    } catch { /* isolated from other recipients in the batch */ }
  }
  return n;
}
