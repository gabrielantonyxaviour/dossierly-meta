import { z } from "zod";
import { writeAudit } from "@/lib/admin/audit";
import type { Env } from "@/lib/server/env";
import { ApiError } from "@/lib/server/http";
import { b64url, randomId } from "@/lib/server/util";
import { HOUSEHOLD_PEOPLE } from "./plans";

/** A trial is the Household year plan for this long, with a modest usage cap (see TRIAL_LETTERS and the assistant's allowance). */
export const TRIAL_HOURS = 72;
/** Letters read over the account's lifetime while on a trial (free letters included). Nominal: Gabriel, 1 Dec 2026. */
export const TRIAL_LETTERS = 15;

export type TrialOffer = {
  id: string; kind: "email" | "link"; email: string | null; path: string | null; hours: number; maxUses: number | null;
  uses: number; entryExpiresAt: string | null; note: string; createdBy: string; createdAt: string; active: boolean;
  lastUsedAt: string | null;
};

const isoDate = z.string().max(40).refine((v) => !Number.isNaN(Date.parse(v)), "invalid date").transform((v) => Date.parse(v));
const note = z.string().trim().max(300).default("");

export const trialOfferInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("email"), email: z.string().trim().toLowerCase().max(254).pipe(z.email()), note }).strict(),
  z.object({
    kind: z.literal("link"), maxUses: z.number().int().min(1).max(100_000).nullish(), entryExpiresAt: isoDate.nullish(), note,
  }).strict(),
]);
export const trialIdInput = z.object({ id: z.string().min(3).max(60) }).strict();
export const trialClaimInput = z.object({ token: z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/) }).strict();

type Row = {
  id: string; kind: "email" | "link"; email: string | null; token: string | null; hours: number; max_uses: number | null;
  entry_expires_at: number | null; note: string; created_by: string; created_at: number; disabled_at: number | null;
  uses: number; last_used: number | null;
};
const SELECT = `SELECT o.*, (SELECT COUNT(*) FROM trials t WHERE t.offer_id = o.id) AS uses,
  (SELECT MAX(started_at) FROM trials t WHERE t.offer_id = o.id) AS last_used FROM trial_offers o`;
const iso = (v: number | null) => (v === null ? null : new Date(v).toISOString());
const isActive = (r: Row, now: number) => r.disabled_at === null && (r.entry_expires_at === null || r.entry_expires_at > now)
  && (r.max_uses === null || r.uses < r.max_uses);

const toOffer = (r: Row, now: number): TrialOffer => ({
  id: r.id, kind: r.kind, email: r.email, path: r.token ? `/trial/${r.token}` : null, hours: r.hours, maxUses: r.max_uses,
  uses: r.uses, entryExpiresAt: iso(r.entry_expires_at), note: r.note, createdBy: r.created_by,
  createdAt: new Date(r.created_at).toISOString(), active: isActive(r, now), lastUsedAt: iso(r.last_used),
});

export async function listTrialOffers(env: Env, now = Date.now()): Promise<TrialOffer[]> {
  const { results } = await env.DB.prepare(`${SELECT} ORDER BY o.created_at DESC, o.rowid DESC`).all<Row>();
  return results.map((r) => toOffer(r, now));
}

async function getOffer(env: Env, id: string, now: number): Promise<TrialOffer> {
  const r = await env.DB.prepare(`${SELECT} WHERE o.id = ?`).bind(id).first<Row>();
  if (!r) throw new ApiError(404, "No such trial", "not_found");
  return toOffer(r, now);
}

/**
 * Starts (or, for an admin's email trial, restarts) a trial: one `trials` row per account and a household_year entitlement
 * with source 'trial'. Returns when it ends, or null when a link meets an account that already had a trial.
 */
async function startTrial(env: Env, accountId: string, offer: Pick<Row, "id" | "hours">, replace: boolean, now: number): Promise<number | null> {
  const ends = now + offer.hours * 3_600_000;
  const verb = replace ? "INSERT OR REPLACE" : "INSERT OR IGNORE";
  const r = await env.DB.prepare(`${verb} INTO trials (account_id, offer_id, started_at, ends_at) VALUES (?, ?, ?, ?)`)
    .bind(accountId, offer.id, now, ends).run();
  if (!r.meta?.changes) return null;
  await env.DB.prepare(
    "INSERT OR IGNORE INTO entitlements (id, user_id, purchase_id, plan, people_limit, starts_at, expires_at, source) VALUES (?, ?, ?, 'household_year', ?, ?, ?, 'trial')",
  ).bind(randomId("ent", 9), accountId, `trial_${offer.id}_${accountId}`, HOUSEHOLD_PEOPLE, now, ends).run();
  return ends;
}

export async function createTrialOffer(env: Env, actor: string, input: z.infer<typeof trialOfferInput>, now = Date.now()): Promise<TrialOffer> {
  const id = randomId("tr", 10);
  if (input.kind === "email") {
    const r = await env.DB.prepare(
      "INSERT OR IGNORE INTO trial_offers (id, kind, email, hours, note, created_by, created_at) VALUES (?, 'email', ?, ?, ?, ?, ?)",
    ).bind(id, input.email, TRIAL_HOURS, input.note, actor, now).run();
    if (!r.meta?.changes) throw new ApiError(409, "That email already has a trial. Remove it first to give a new one.", "trial_exists");
    await writeAudit(env, actor, "trial.add", input.email, `${TRIAL_HOURS}h trial by email`, now);
    // Someone who already has an account gets it now; everyone else at their first verified sign-in.
    const account = await env.DB.prepare("SELECT user_id FROM email_identities WHERE email = ?").bind(input.email).first<{ user_id: string }>();
    if (account) await applyEmailTrial(env, account.user_id, input.email, now);
    return getOffer(env, id, now);
  }
  if (input.entryExpiresAt && input.entryExpiresAt <= now) throw new ApiError(400, "Expiry must be in the future", "invalid_expiry");
  const token = b64url(crypto.getRandomValues(new Uint8Array(12)));
  await env.DB.prepare(
    "INSERT INTO trial_offers (id, kind, token, hours, max_uses, entry_expires_at, note, created_by, created_at) VALUES (?, 'link', ?, ?, ?, ?, ?, ?, ?)",
  ).bind(id, token, TRIAL_HOURS, input.maxUses ?? null, input.entryExpiresAt ?? null, input.note, actor, now).run();
  await writeAudit(env, actor, "trial.add", "share link", `${TRIAL_HOURS}h trial link${input.maxUses ? `, ${input.maxUses} uses` : ""}`, now);
  return getOffer(env, id, now);
}

/** Email trials are removed (so the address can get a new one later); links are switched off. Running trials keep going. */
export async function removeTrialOffer(env: Env, actor: string, id: string, now = Date.now()): Promise<{ ok: true }> {
  const r = await env.DB.prepare("SELECT kind, email FROM trial_offers WHERE id = ?").bind(id).first<{ kind: string; email: string | null }>();
  if (!r) throw new ApiError(404, "No such trial", "not_found");
  if (r.kind === "email") await env.DB.prepare("DELETE FROM trial_offers WHERE id = ?").bind(id).run();
  else await env.DB.prepare("UPDATE trial_offers SET disabled_at = ? WHERE id = ? AND disabled_at IS NULL").bind(now, id).run();
  await writeAudit(env, actor, r.kind === "email" ? "trial.remove" : "trial.disable", r.email ?? "share link", "", now);
  return { ok: true };
}

/** Called after a verified sign-in (and when the admin adds an email that already has an account). Never throws on "nothing to do". */
export async function applyEmailTrial(env: Env, accountId: string, email: string, now = Date.now()): Promise<boolean> {
  const r = await env.DB.prepare(`${SELECT} WHERE o.kind = 'email' AND o.email = ?`).bind(email.trim().toLowerCase()).first<Row>();
  if (!r || r.disabled_at !== null) return false;
  const had = await env.DB.prepare("SELECT 1 AS x FROM trials WHERE account_id = ? AND offer_id = ?").bind(accountId, r.id).first();
  if (had) return false;
  const ends = await startTrial(env, accountId, r, true, now);
  if (ends) await writeAudit(env, "system", "trial.started", r.email ?? accountId, `by email, account ${accountId}, ends ${new Date(ends).toISOString()}`, now);
  return !!ends;
}

export type LinkCheck = { ok: true; hours: number } | { ok: false; code: "trial_invalid" | "trial_expired" | "trial_used_up" };

/** What the share-link page shows before anyone signs in. */
export async function checkTrialLink(env: Env, token: string, now = Date.now()): Promise<LinkCheck> {
  if (!trialClaimInput.safeParse({ token }).success) return { ok: false, code: "trial_invalid" };
  const r = await env.DB.prepare(`${SELECT} WHERE o.kind = 'link' AND o.token = ?`).bind(token).first<Row>();
  if (!r || r.disabled_at !== null) return { ok: false, code: "trial_invalid" };
  if (r.entry_expires_at !== null && r.entry_expires_at <= now) return { ok: false, code: "trial_expired" };
  if (r.max_uses !== null && r.uses >= r.max_uses) return { ok: false, code: "trial_used_up" };
  return { ok: true, hours: r.hours };
}

/** A signed-in account takes a trial from a share link. One trial per account, never on top of a paid plan. */
export async function claimTrialLink(env: Env, accountId: string, token: string, hasPaidPlan: boolean, now = Date.now()): Promise<{ endsAt: string }> {
  const check = await checkTrialLink(env, token, now);
  if (!check.ok) {
    const msg = { trial_invalid: "This trial link is not valid.", trial_expired: "This trial link has expired.", trial_used_up: "This trial link has been used up." };
    throw new ApiError(check.code === "trial_invalid" ? 404 : 410, msg[check.code], check.code);
  }
  if (hasPaidPlan) throw new ApiError(409, "You already have a plan, so you don't need a trial.", "trial_has_plan");
  const r = await env.DB.prepare(`${SELECT} WHERE o.token = ?`).bind(token).first<Row>();
  const ends = r ? await startTrial(env, accountId, r, false, now) : null;
  if (!ends) throw new ApiError(409, "You have already had a free trial.", "trial_already");
  await writeAudit(env, "system", "trial.started", accountId, `by link ${r!.id}, ends ${new Date(ends).toISOString()}`, now);
  return { endsAt: new Date(ends).toISOString() };
}
