import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount } from "@/lib/account/delete";
import * as cases from "@/lib/case/client";
import * as rate from "@/lib/server/ratelimit";
import * as environment from "@/lib/server/env";
import * as ledger from "@/lib/server/ledger";
import { freshLocalEnv } from "@/lib/server/local";
import { createAccountUser } from "@/lib/server/session";

const id = "u_race";
let env: environment.Env;

beforeEach(async () => {
  env = freshLocalEnv();
  vi.spyOn(environment, "getEnv").mockReturnValue(env);
  await createAccountUser(env, id, "device");
});
afterEach(() => vi.restoreAllMocks());

describe("account deletion review: in-flight writes", () => {
  it("retires late live and orphaned pool addresses and sweeps writes made after the first cleanup", async () => {
    await env.DB.prepare("INSERT INTO inbound_addresses (account_id,local_part,created_at) VALUES (?, 'old',1)")
      .bind(id).run();
    const batch = env.DB.batch.bind(env.DB);
    let calls = 0;
    vi.spyOn(env.DB, "batch").mockImplementation(async statements => {
      if (++calls !== 2) return batch(statements);
      await env.DB.prepare("INSERT INTO inbound_addresses (account_id,local_part,created_at) VALUES (?,'late',2)")
        .bind(id).run();
      await env.DB.prepare(`INSERT INTO inbound_pool (local_part,claimed_by,claimed_at)
        VALUES ('late',?,2), ('orphan',?,2), ('other','u_other',2)`)
        .bind(id, id).run();
      const result = await batch(statements);
      await cases.caseClient(id).patchProfile({ fullName: "Marta Kowalska" });
      await rate.rateLimit(env, id, "late", 1, 60);
      await env.BLOBS.put(`case/${id}/late`, "late content");
      await env.CACHE.put(`obvoice:${id}:late`, "late speech");
      return result;
    });
    await deleteAccount(env, id);
    expect((await env.DB.prepare("SELECT local_part FROM inbound_retired ORDER BY local_part").all()).results)
      .toEqual([{ local_part: "late" }, { local_part: "old" }, { local_part: "orphan" }]);
    expect((await env.DB.prepare("SELECT local_part FROM inbound_pool").all()).results)
      .toEqual([{ local_part: "other" }]);
    expect(await env.DB.prepare("SELECT * FROM inbound_addresses").first()).toBeNull();
    expect((await cases.caseClient(id).snapshot()).profile.fullName).toBeNull();
    expect((await rate.rateLimit(env, id, "late", 1, 60)).ok).toBe(true);
    expect(await env.BLOBS.get(`case/${id}/late`)).toBeNull();
    expect(await env.CACHE.get(`obvoice:${id}:late`)).toBeNull();
  });

  it.each([false, true])("continues every second-pass wipe, even if logging also fails: %s", async logFails => {
    const caseWipe = vi.spyOn(cases, "deleteCaseData")
      .mockResolvedValueOnce(undefined).mockRejectedValue(new Error("private case error"));
    const userWipe = vi.spyOn(rate, "deleteUserData")
      .mockResolvedValueOnce(undefined).mockRejectedValue(new Error("private user error"));
    const r2 = vi.spyOn(env.BLOBS, "list").mockResolvedValueOnce({ objects: [], truncated: false })
      .mockResolvedValueOnce({ objects: [], truncated: false })
      .mockResolvedValueOnce({ objects: [], truncated: false })
      .mockResolvedValueOnce({ objects: [], truncated: false })
      // Deleted cases' kept copies (archives/<account>/) are erased in the first pass too.
      .mockResolvedValueOnce({ objects: [], truncated: false }).mockRejectedValue(new Error("private R2 error"));
    const kv = vi.spyOn(env.CACHE, "list").mockResolvedValueOnce({ keys: [], list_complete: true })
      .mockResolvedValueOnce({ keys: [], list_complete: true }).mockRejectedValue(new Error("private KV error"));
    const log = vi.spyOn(ledger, "recordLedger");
    if (logFails) log.mockRejectedValue(new Error("private ledger error"));
    await expect(deleteAccount(env, id)).resolves.toBeUndefined();
    expect(caseWipe).toHaveBeenCalledTimes(2);
    expect(userWipe).toHaveBeenCalledTimes(2);
    expect(r2).toHaveBeenCalledTimes(7); // 4 case roots + archives, then the second-pass sweep and archive retry
    expect(kv).toHaveBeenCalledTimes(3);
    expect(log).toHaveBeenCalledTimes(4);
    expect(log.mock.calls.map(([, entry]) => entry.detail)).toEqual(
      ["case", "user", "r2", "kv"].map(store => ({ accountId: id, store })),
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain("private");
    expect(await env.DB.prepare("SELECT id FROM users WHERE id=?").bind(id).first()).toBeNull();
  });
});
