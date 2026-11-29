import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteAccount } from "@/lib/account/delete";
import { removePerson } from "@/lib/account/remove-person";
import { writeCaseBlob, writeCaseCache } from "@/lib/account/write-case-blob";
import { caseClient } from "@/lib/case/client";
import { caseKey } from "@/lib/people/identity";
import * as environment from "@/lib/server/env";
import { freshLocalEnv } from "@/lib/server/local";
import { rateLimit } from "@/lib/server/ratelimit";
import { createAccountUser } from "@/lib/server/session";

let env: environment.Env;
let owner: string;
let other: string;
const person = "p_ada";
const sibling = "p_filip";

const statement = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(...values);
const add = (accountId: string, id: string) => statement(
  "INSERT INTO people (user_id,id,name,relation,created_at) VALUES (?,?,'Ada Nowak','child',1)", accountId, id,
).run();

beforeEach(async () => {
  env = freshLocalEnv();
  vi.spyOn(environment, "getEnv").mockReturnValue(env);
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Network disabled"); }));
  owner = `u_${crypto.randomUUID()}`;
  other = `u_${crypto.randomUUID()}`;
  for (const id of [owner, other]) await createAccountUser(env, id, "device");
  await add(owner, person);
  await add(owner, sibling);
  await add(other, "p_joanna");
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function seedCase(accountId: string, id: string) {
  const key = caseKey(accountId, id);
  await caseClient(key).patchProfile({ fullName: "Ada Nowak" });
  await rateLimit(env, key, "case", 1, 60);
  await env.BLOBS.put(`inbound/${key}/mail.json`, "letter");
  await env.CACHE.put(`obvoice:${key}:intake`, "speech");
  await env.DB.batch([
    statement("INSERT INTO tasks (id,user_id,kind,created_at,updated_at) VALUES (?,?,'letter',1,1)", key, key),
    statement("INSERT INTO watch_messages (account_id,person_id,message_id,status,claimed_at) VALUES (?,?,'letter','done',1)",
      accountId, id),
    statement("INSERT INTO runs (id,user_id,person_id,ts,model,ms,ran_on) VALUES (?,?,?,1,'test',1,'local')",
      key, accountId, id),
    statement(`INSERT INTO ledger (chain_id,seq,user_id,person_id,ts,kind,what,prev_hash,hash)
      VALUES (?,1,?,?,1,'job','read','zero','hash')`, key, accountId, id),
    statement("INSERT INTO onboarding_progress (account_id,person_id,updated_at) VALUES (?,?,1)", accountId, id),
  ]);
}

async function expectCase(accountId: string, id: string, erased: boolean) {
  const key = caseKey(accountId, id);
  expect((await caseClient(key).snapshot()).profile.fullName).toBe(erased ? null : "Ada Nowak");
  expect((await rateLimit(env, key, "case", 1, 60)).ok).toBe(erased);
  expect(Boolean(await env.BLOBS.get(`inbound/${key}/mail.json`))).toBe(!erased);
  expect(await env.CACHE.get(`obvoice:${key}:intake`)).toBe(erased ? null : "speech");
  expect(Boolean(await statement("SELECT 1 FROM tasks WHERE user_id = ?", key).first())).toBe(!erased);
  expect(Boolean(await statement("SELECT 1 FROM ledger WHERE chain_id = ?", key).first())).toBe(!erased);
  for (const table of ["watch_messages", "onboarding_progress"]) {
    expect(Boolean(await statement(`SELECT 1 FROM ${table} WHERE account_id = ? AND person_id = ?`, accountId, id)
      .first())).toBe(!erased);
  }
  expect(await statement("SELECT user_id,person_id FROM runs WHERE id = ?", key).first())
    .toEqual({ user_id: erased ? null : accountId, person_id: erased ? null : id });
}

describe("per-person erasure", () => {
  it("rejects holder or cross-account deletion and only retires the selected person's data and address", async () => {
    for (const id of ["me", person, sibling]) await seedCase(owner, id);
    await seedCase(other, "p_joanna");
    await statement(`INSERT INTO inbound_addresses (account_id, person_id, local_part, created_at)
      VALUES (?,?,'case-aaaaaaaaaa',1), (?,?,'case-bbbbbbbbbb',1)`, owner, person, owner, sibling).run();
    await expect(removePerson(env, owner, "me")).rejects.toMatchObject({ status: 409, code: "holder_protected" });
    await expect(removePerson(env, other, person)).rejects.toMatchObject({ status: 403, code: "not_your_person" });
    await removePerson(env, owner, person); // A member can be removed after a household plan expires.
    await expectCase(owner, person, true);
    for (const id of ["me", sibling]) await expectCase(owner, id, false);
    await expectCase(other, "p_joanna", false);
    expect((await statement("SELECT local_part FROM inbound_retired").all()).results)
      .toEqual([{ local_part: "case-aaaaaaaaaa" }]);
    expect((await statement("SELECT local_part FROM inbound_addresses").all()).results)
      .toEqual([{ local_part: "case-bbbbbbbbbb" }]);
    expect(await statement("SELECT * FROM people WHERE user_id=? AND id=?", owner, person).first()).toBeNull();
  });

  it("removes the migrated legacy entry while preserving the holder and the remaining household", async () => {
    const household = [person, sibling].map(id => ({
      id, name: id === person ? "Ada Nowak" : "Filip Nowak", relation: "child",
      birthYear: 2016, under16: true, permitType: "temporary_residence_family",
    }));
    await caseClient(owner).patchProfile({ fullName: "Anna Nowak", household });
    await statement("UPDATE people SET legacy_profile_id=? WHERE user_id=? AND id=?", person, owner, person).run();
    await removePerson(env, owner, person);
    expect((await caseClient(owner).snapshot()).profile).toMatchObject({
      fullName: "Anna Nowak", household: [household[1]],
    });
  });

  it("keeps an interrupted cleanup addressable and lets a fresh deletion request finish it", async () => {
    await seedCase(owner, person);
    vi.spyOn(env.BLOBS, "delete").mockRejectedValueOnce(new Error("Storage unavailable"));
    await expect(removePerson(env, owner, person)).rejects.toThrow();
    expect(await statement("SELECT state FROM people WHERE user_id=? AND id=?", owner, person).first())
      .toEqual({ state: "deleting" });
    await removePerson(env, owner, person);
    await expectCase(owner, person, true);
  });

  it("discards writes from jobs and voice sessions that finish after removal", async () => {
    await removePerson(env, owner, person);
    const key = caseKey(owner, person);
    await expect(caseClient(key).patchProfile({ fullName: "Ada Nowak" })).rejects.toMatchObject({ status: 410 });
    const blob = `looks/${key}/late.json`;
    const cache = `obvoice:${key}:late`;
    await expect(writeCaseBlob(env, key, blob, "private")).rejects.toMatchObject({ status: 410 });
    await expect(writeCaseCache(env, key, cache, "private", 300)).rejects.toMatchObject({ status: 410 });
    expect(await env.BLOBS.get(blob)).toBeNull();
    expect(await env.CACHE.get(cache)).toBeNull();
    await statement("INSERT INTO runs (id,user_id,person_id,ts,model,ms,ran_on) VALUES ('late',?,?,1,'test',1,'local')",
      owner, person).run();
    expect(await statement("SELECT user_id,person_id FROM runs WHERE id='late'").first())
      .toEqual({ user_id: null, person_id: null });
    await expect(statement(`INSERT INTO tasks (id,user_id,kind,created_at,updated_at)
      VALUES ('late',?,'letter',1,1)`, key).run()).rejects.toThrow("case removed");
    await statement(`INSERT INTO ledger (chain_id,seq,user_id,person_id,ts,kind,what,prev_hash,hash)
      VALUES (?,1,?,?,1,'job','read','zero','hash')`, key, owner, person).run();
    expect(await statement("SELECT 1 FROM ledger WHERE chain_id=?", key).first()).toBeNull();
  });

  it("erases the holder, active people and partially deleted people on account deletion", async () => {
    for (const id of ["me", person, sibling]) await seedCase(owner, id);
    await seedCase(other, "p_joanna");
    await statement("UPDATE people SET state='deleting' WHERE user_id=? AND id=?", owner, sibling).run();
    await deleteAccount(env, owner);
    for (const id of ["me", person, sibling]) await expectCase(owner, id, true);
    await expectCase(other, "p_joanna", false);
    expect((await statement("SELECT id FROM people WHERE user_id=?", owner).all()).results).toEqual([]);
  });

  it("closes registration before enumerating stores and leaves storage cleanup retryable", async () => {
    await seedCase(owner, person);
    vi.spyOn(env.BLOBS, "delete").mockRejectedValueOnce(new Error("Storage unavailable"));
    await expect(deleteAccount(env, owner)).rejects.toThrow();
    await expect(add(owner, "p_new")).rejects.toThrow("erasure in progress");
    await deleteAccount(env, owner);
    await expectCase(owner, person, true);
    await expect(add(owner, "p_new")).rejects.toThrow();
  });
});
