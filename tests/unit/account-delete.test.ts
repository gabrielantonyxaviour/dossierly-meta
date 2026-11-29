import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount } from "@/lib/account/delete";
import { caseClient } from "@/lib/case/client";
import { accountForRecipient, getOrCreateAddress, type InboundEnv } from "@/lib/inbound/address";
import { applyWhitelist } from "@/lib/admin/whitelist";
import * as environment from "@/lib/server/env";
import { freshLocalEnv } from "@/lib/server/local";
import { emailAccount } from "@/lib/server/email-accounts";
import { createAccountUser, requireUser, SAMPLE_USER_ID, sessionCookie } from "@/lib/server/session";
import { rateLimit } from "@/lib/server/ratelimit";
import * as ledger from "@/lib/server/ledger";
import { POST } from "@/app/api/account/delete/route";
import { ACCOUNT, BILLING_TABLES, EMAIL, PERSONAL_TABLES, seedAccount } from "./account-delete-fixtures";

let env: InboundEnv;
let cookie: string;
const request = (body: unknown = { confirm: "DELETE" }, session = cookie, origin = "http://localhost:3000") =>
  new Request("http://localhost:3000/api/account/delete", {
    method: "POST", headers: { cookie: session, origin, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  env = Object.assign(freshLocalEnv(), {
    INBOUND_MAIL_DOMAIN: "in.example.test", INBOUND_POOL: "on", COMPOSIO_API_KEY: "test",
    COMPOSIO_PROJECT_ID: "test",
  });
  vi.spyOn(environment, "getEnv").mockReturnValue(env);
  await seedAccount(env);
  cookie = (await sessionCookie(ACCOUNT, env)).split(";")[0];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const id = new URL(url).pathname.split("/").at(-1)!;
    if (init?.method === "DELETE") return Response.json({ ok: true });
    return Response.json({
      id, user_id: `dossierly:${ACCOUNT}`, toolkit: { slug: id === "ca_calendar" ? "googlecalendar" : "gmail" },
      auth_config: { id: id === "ca_calendar" ? "ac_calendar" : "ac_mail" },
    });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("account deletion", () => {
  it("erases all personal tables and keeps accounting, promo usage and one anonymized deletion event", async () => {
    await deleteAccount(env, ACCOUNT);
    for (const table of PERSONAL_TABLES) {
      expect((await env.DB.prepare(`SELECT * FROM ${table}`).all()).results, table).toEqual([]);
    }
    for (const table of BILLING_TABLES) {
      const rows = (await env.DB.prepare(`SELECT * FROM ${table}`).all()).results;
      expect(rows, table).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toContain(EMAIL);
    }
    const audit = (await env.DB.prepare("SELECT * FROM audit_log").all()).results;
    expect(audit).toHaveLength(3);
    expect(JSON.stringify(audit)).not.toContain(EMAIL);
    expect(audit.find(row => row.id === "audit")?.detail).toBe("Marta Kowalska signed in");
    expect(audit.filter(row => row.action === "account.deleted")).toEqual([
      expect.objectContaining({ actor: ACCOUNT, subject: ACCOUNT, detail: "" }),
    ]);
    expect(await env.DB.prepare("SELECT status,promo_id FROM purchases").first())
      .toEqual({ status: "succeeded", promo_id: "promo" });
    expect(await env.DB.prepare("SELECT created_by FROM promo_codes").first()).toEqual({ created_by: ACCOUNT });
    const deletions = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "DELETE");
    expect(deletions.map(([url]) => String(url).split("/").at(-1)).sort())
      .toEqual(["ca_calendar", "ca_intent", "ca_mail", "ca_retired"]);
  });

  it("retires addresses permanently, including a pool claim that never became a live address", async () => {
    await env.DB.prepare("INSERT INTO inbound_pool (local_part,claimed_by,claimed_at) VALUES ('case-cccccccccc',?,1)").bind(ACCOUNT).run();
    await deleteAccount(env, ACCOUNT);
    expect(await accountForRecipient(env, "case-aaaaaaaaaa@in.example.test")).toBeNull();
    expect((await getOrCreateAddress(env, "fresh")).address).toBe("case-bbbbbbbbbb@in.example.test");
    expect((await env.DB.prepare("SELECT local_part FROM inbound_retired ORDER BY local_part").all()).results)
      .toEqual([{ local_part: "case-aaaaaaaaaa" }, { local_part: "case-cccccccccc" }]);
    // Even re-importing a provisioning list cannot make a retired local part assignable.
    await env.DB.prepare("INSERT INTO inbound_pool (local_part) VALUES ('case-aaaaaaaaaa')").run();
    await expect(getOrCreateAddress(env, "another")).rejects.toMatchObject({ code: "address_pool_empty" });
  });

  it("can run twice and keeps a used whitelist grant unavailable on a fresh empty signup", async () => {
    await deleteAccount(env, ACCOUNT);
    await deleteAccount(env, ACCOUNT);
    const fresh = await emailAccount(env, EMAIL, null, Date.now());
    expect(fresh).not.toBe(ACCOUNT);
    expect(await applyWhitelist(env, fresh, EMAIL)).toBe(false);
    expect(await env.DB.prepare("SELECT used_at,used_by_account FROM email_whitelist").first())
      .toEqual({ used_at: 1, used_by_account: ACCOUNT });
    expect(await env.DB.prepare("SELECT account_id FROM onboarding_progress WHERE account_id=?").bind(fresh).first())
      .toBeNull();
    expect((await caseClient(fresh).snapshot()).documents).toEqual([]);
    expect((await env.DB.prepare("SELECT * FROM audit_log WHERE action='account.deleted'").all()).results)
      .toHaveLength(1);
  });

  it("clears the cookie, rejects a replay, and never authenticates a resurrected billing-only row", async () => {
    expect(await requireUser(request())).toMatchObject({ accountId: ACCOUNT });
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, hadPaidPlan: false });
    expect(response.headers.get("set-cookie")).toContain("settla_uid=;");
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    await expect(requireUser(request())).rejects.toMatchObject({ status: 401 });
    await createAccountUser(env, ACCOUNT, "device");
    await expect(requireUser(request())).rejects.toMatchObject({ status: 401 });
    const fresh = await emailAccount(env, EMAIL, null, Date.now());
    expect(fresh).not.toBe(ACCOUNT);
    expect((await POST(request())).status).toBe(401);
  });

  it.each([{}, { confirm: "delete" }, { confirm: 1 }, { confirm: "DELETE", userId: "other" }, null])(
    "rejects an invalid confirmation: %j", async body => {
      expect((await POST(request(body))).status).toBe(400);
      expect(await env.DB.prepare("SELECT id FROM users WHERE id=?").bind(ACCOUNT).first()).not.toBeNull();
    },
  );

  it("rejects no session, the demo cookie and cross-origin requests", async () => {
    expect((await POST(request(undefined, ""))).status).toBe(401);
    const demo = (await sessionCookie(SAMPLE_USER_ID, env)).split(";")[0];
    const response = await POST(request(undefined, demo));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "sample_account" });
    expect((await POST(request(undefined, cookie, "https://other.test"))).status).toBe(403);
    await expect(deleteAccount(env, SAMPLE_USER_ID)).rejects.toMatchObject({ status: 403 });
  });

  it("deletes the account while viewing the sample without touching the shared case", async () => {
    await env.DB.prepare("UPDATE users SET active_case='sample' WHERE id=?").bind(ACCOUNT).run();
    await caseClient(SAMPLE_USER_ID).patchProfile({ fullName: "Arjun Sharma" });
    expect((await POST(request())).status).toBe(200);
    expect((await caseClient(SAMPLE_USER_ID).snapshot()).profile.fullName).toBe("Arjun Sharma");
  });

  it("continues after provider failures and logs only an opaque reference through the existing ledger helper", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("sensitive provider body"));
    await deleteAccount(env, ACCOUNT);
    expect(await env.DB.prepare("SELECT id FROM users WHERE id=?").bind(ACCOUNT).first()).toBeNull();
    const logs = (await env.DB.prepare("SELECT user_id,what,detail FROM ledger WHERE chain_id='global'").all()).results;
    expect(logs).toHaveLength(4);
    expect(logs.map(row => JSON.parse(String(row.detail)))).toEqual([
      { accountId: ACCOUNT, brokerId: "ca_mail" }, { accountId: ACCOUNT, brokerId: "ca_calendar" },
      { accountId: ACCOUNT, brokerId: "ca_intent" }, { accountId: ACCOUNT, brokerId: "ca_retired" },
    ]);
    expect(JSON.stringify(logs)).not.toContain("sensitive");
  });

  it("continues deleting when provider revocation and its ledger logging both fail", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("private provider failure"));
    const log = vi.spyOn(ledger, "recordLedger").mockRejectedValue(new Error("private log failure"));
    await expect(deleteAccount(env, ACCOUNT)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledTimes(4);
    expect(await env.DB.prepare("SELECT id FROM users WHERE id=?").bind(ACCOUNT).first()).toBeNull();
  });

  it("wipes case state, deadlines and rate limits and paginates R2 and KV without touching another user", async () => {
    await caseClient(ACCOUNT).patchProfile({ fullName: "Marta Kowalska" });
    await rateLimit(env, ACCOUNT, "test", 1, 60);
    expect((await rateLimit(env, ACCOUNT, "test", 1, 60)).ok).toBe(false);
    const roots = ["looks", "case", "inbound", "photos"];
    for (const root of roots) {
      for (let i = 0; i < 1002; i++) await env.BLOBS.put(`${root}/${ACCOUNT}/${i}`, "private");
      await env.BLOBS.put(`${root}/${ACCOUNT}2/keep`, "other user");
    }
    for (let i = 0; i < 1002; i++) await env.CACHE.put(`obscan:v8:${ACCOUNT}:${i}`, "private");
    await env.CACHE.put(`obvoice:${ACCOUNT}:speech`, "private speech");
    await env.CACHE.put(`obvoice:${ACCOUNT}2:speech`, "other user");
    await deleteAccount(env, ACCOUNT);
    expect((await caseClient(ACCOUNT).snapshot()).profile.fullName).toBeNull();
    expect((await rateLimit(env, ACCOUNT, "test", 1, 60)).ok).toBe(true);
    for (const root of roots) {
      expect((await env.BLOBS.list!({ prefix: `${root}/${ACCOUNT}/` })).objects).toEqual([]);
      expect(await env.BLOBS.get(`${root}/${ACCOUNT}2/keep`)).not.toBeNull();
    }
    expect((await env.CACHE.list!({ prefix: `obscan:v8:${ACCOUNT}:` })).keys).toEqual([]);
    expect(await env.CACHE.get(`obvoice:${ACCOUNT}:speech`)).toBeNull();
    expect(await env.CACHE.get(`obvoice:${ACCOUNT}2:speech`)).toBe("other user");
  });

  it("keeps the user authenticatable for retry after a storage failure and returns a generic error", async () => {
    vi.spyOn(env.BLOBS, "delete").mockRejectedValueOnce(new Error("private database detail"));
    await env.BLOBS.put(`case/${ACCOUNT}/scan`, "private");
    const response = await POST(request());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Something went wrong on our side", code: "internal" });
    expect(await requireUser(request())).toMatchObject({ accountId: ACCOUNT });
    expect((await POST(request())).status).toBe(200);
  });

  it("keeps other users' personal rows and enforces their append-only ledger", async () => {
    await createAccountUser(env, "u_other", "device");
    await env.DB.prepare("INSERT INTO tasks (id,user_id,kind,created_at,updated_at) VALUES ('other','u_other','letter',1,1)").run();
    await env.DB.prepare(`INSERT INTO ledger (chain_id,seq,user_id,ts,kind,what,prev_hash,hash)
      VALUES ('u_other',1,'u_other',1,'job','keep','zero','hash')`).run();
    await deleteAccount(env, ACCOUNT);
    expect(await env.DB.prepare("SELECT id FROM tasks").first()).toEqual({ id: "other" });
    await expect(env.DB.prepare("DELETE FROM ledger WHERE user_id='u_other'").run()).rejects.toThrow("append-only");
  });

  it("rolls back D1 erasure and session revocation together if the final batch fails", async () => {
    await env.DB.prepare(`CREATE TRIGGER simulate_failure BEFORE DELETE ON users
      BEGIN SELECT RAISE(ABORT, 'simulated failure'); END`).run();
    expect((await POST(request())).status).toBe(500);
    expect(await requireUser(request())).toMatchObject({ accountId: ACCOUNT });
    expect(await env.DB.prepare("SELECT account_id FROM account_deletions").first()).toBeNull();
    expect(await env.DB.prepare("SELECT email FROM email_identities").first()).toEqual({ email: EMAIL });
    expect(await env.DB.prepare("SELECT chain_id FROM ledger WHERE user_id=?").bind(ACCOUNT).first())
      .toEqual({ chain_id: ACCOUNT });
    await env.DB.prepare("DROP TRIGGER simulate_failure").run();
    expect((await POST(request())).status).toBe(200);
  });
});
